import hashlib
import hmac
import logging
import os
import secrets
from contextlib import asynccontextmanager
from datetime import date, datetime, time, timezone
from typing import Annotated, Optional

import jwt
from fastapi import BackgroundTasks, Depends, FastAPI, Form, Header, HTTPException, Query, Request, Response, status
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text
from sqlalchemy.orm import Session

from . import __version__, auth, crud, database, deps, mailer, models, photos, push, schemas
from .timeutil import utcnow

logger = logging.getLogger("tasker")
Parent = deps.require_role(models.UserRole.parent)
Child = deps.require_role(models.UserRole.child)
Admin = deps.require_role(models.UserRole.admin)
MIN_ADMIN_PASSWORD = 12
MAX_PUSH_DEVICES = 5
MAX_WAITING_IDEAS = 10
MAX_WAITING_MONEY_REQUESTS = 5


def _fingerprint(password: str) -> str:
    """Remembers which ADMIN_PASSWORD was last applied without being a password hash anyone could crack: it needs the app's secret key."""
    return hmac.new(auth.SECRET_KEY.encode(), password.encode(), hashlib.sha256).hexdigest()


def create_default_admin(db: Session) -> None:
    admin_email = os.getenv("ADMIN_EMAIL")
    if not admin_email and os.getenv("APP_ENV", "").lower() in ("prod", "production"):
        logger.warning("ADMIN_EMAIL is not set in production, so no admin account was created or promoted. Set it and restart.")
        return
    admin_email = admin_email or "admin@example.com"
    admin_password = os.getenv("ADMIN_PASSWORD")
    admin_username = os.getenv("ADMIN_USERNAME", "admin")
    if admin_password and len(admin_password) < MIN_ADMIN_PASSWORD:
        logger.error("ADMIN_PASSWORD is shorter than %s characters and was ignored; set a longer one.", MIN_ADMIN_PASSWORD)
        admin_password = None
    holder = crud.get_user_by_email(db, admin_email)
    if holder and holder.role != models.UserRole.admin:
        # Nobody is promoted because of their name or address: the admin is the account the bootstrap made.
        logger.warning("%s belongs to a user who is not an admin, so no admin was created or promoted.", admin_email)
        return
    # An admin whose address or name was changed in the settings is found again, but only an account that already is an admin.
    legacy = (crud.get_user_by_username(db, admin_username), crud.get_user_by_email(db, "admin@tasker.local"))
    existing = holder or next((user for user in legacy if user and user.role == models.UserRole.admin), None)
    if existing:
        existing.email = admin_email
        if crud.get_user_by_username(db, admin_username) in (None, existing):
            existing.username = admin_username
        # ADMIN_PASSWORD is a break-glass reset. It is applied only when its value changes, so a
        # password changed inside the app survives later deploys.
        if admin_password:
            fingerprint, stored = _fingerprint(admin_password), crud.get_app_secret(db, "admin_password_fingerprint")
            # An older release stored a bare SHA-256 of the password here; it still means "this value was applied".
            unchanged = stored in (fingerprint, hashlib.sha256(admin_password.encode()).hexdigest())
            if not unchanged and not auth.verify_password(admin_password, existing.hashed_password):
                crud.set_password(db, existing, admin_password)
            if stored != fingerprint:
                crud.set_app_secret(db, "admin_password_fingerprint", fingerprint)
        db.commit()
        return
    if not admin_password and db.query(models.User).filter(models.User.role == models.UserRole.admin).first():
        return
    if not admin_password:
        admin_password = secrets.token_urlsafe(12)
        logger.warning("Created admin %s with generated password %s; set ADMIN_PASSWORD to choose one.", admin_email, admin_password)
    crud.add_user(
        db,
        email=admin_email,
        username=None if crud.get_user_by_username(db, admin_username) else admin_username,
        full_name="Administrator",
        password=admin_password,
        role=models.UserRole.admin,
    )
    crud.set_app_secret(db, "admin_password_fingerprint", _fingerprint(admin_password))


def startup() -> None:
    database.init_db()
    db = database.SessionLocal()
    try:
        if not os.getenv("TASKER_SECRET_KEY"):
            auth.SECRET_KEY = crud.get_or_create_app_secret(db, "jwt_secret")
        create_default_admin(db)
        crud.assign_orphan_families(db)
        crud.ensure_turns(db, db.query(models.Task).filter(models.Task.task_type == models.TaskType.rotating).all())
    finally:
        db.close()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    startup()
    yield


app = FastAPI(title="Family Task Manager API", version=__version__, lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[origin.strip() for origin in os.getenv("FRONTEND_ORIGIN", "http://localhost:5173").split(",") if origin.strip()],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "no-referrer"
    if request.url.path.startswith("/api/") and request.url.path != "/api/health":
        # Answers hold one person's data (or a token). Nothing may keep a copy; the app polls with If-None-Match itself.
        response.headers["Cache-Control"] = "private, no-store"
        response.headers.add_vary_header("Authorization")
    return response


@app.middleware("http")
async def etag_for_polling(request: Request, call_next):
    """Tag each successful API read with a hash of its body. A poll that sends the tag back gets 304 when nothing changed."""
    response = await call_next(request)
    if request.method != "GET" or not request.url.path.startswith("/api/") or response.status_code != 200:
        return response
    body = b"".join([chunk async for chunk in response.body_iterator])
    etag = f'"{hashlib.sha256(body).hexdigest()}"'
    headers = {key: value for key, value in response.headers.items() if key.lower() != "content-length"}
    headers.setdefault("cache-control", "no-cache")  # public answers such as /api/health; the others are already no-store
    headers["ETag"] = etag
    if etag in [tag.strip() for tag in request.headers.get("if-none-match", "").split(",")]:
        return Response(status_code=304, headers=headers)
    return Response(content=body, status_code=200, headers=headers)


def not_found(detail: str = "Task not found") -> HTTPException:
    return HTTPException(status_code=404, detail=detail)


def in_family(task: models.Task, user: models.User) -> bool:
    """Tasks belong to their creator's family, so every parent in a family manages them together."""
    return task.creator.family_id == user.family_id


def owned_task(db: Session, task_id: int, parent: models.User) -> models.Task:
    task = crud.get_task(db, task_id)
    if not task or not in_family(task, parent):
        raise not_found()
    return task


def owned_occurrence(db: Session, occurrence_id: int, parent: models.User) -> models.TaskOccurrence:
    occurrence = crud.get_occurrence(db, occurrence_id)
    if not occurrence or not in_family(occurrence.task, parent):
        raise not_found("Occurrence not found")
    return occurrence


def owned_reward(db: Session, reward_id: int, parent: models.User) -> models.Reward:
    reward = crud.get_reward(db, reward_id)
    if not reward or reward.family_id != parent.family_id:
        raise not_found("Reward not found")
    return reward


def visible_task(db: Session, task_id: int, user: models.User) -> models.Task:
    """A task the user may see: a task from their family's parents or a task assigned to the child."""
    task = crud.get_task(db, task_id)
    if task and user.role == models.UserRole.parent and in_family(task, user):
        return task
    if task and user.role == models.UserRole.child and any(a.child_id == user.id for a in task.assignments):
        return task
    raise not_found()


def token_for(user: models.User) -> dict:
    return {"access_token": auth.create_access_token(user.id, user.role.value, user.token_version), "token_type": "bearer"}


def can_mail(user: models.User) -> bool:
    """Notification mail goes only to an address that has been confirmed."""
    return bool(user.email) and user.email_verified


def verification_capped(email: str, family_id: Optional[int]) -> bool:
    """Mail to an address nobody has confirmed yet is capped: 3 per address and 10 per family per hour.
    The counters live in memory, so they are per process and start again after a restart."""
    return auth.recipient_mail_limiter.is_blocked(email.lower()) or (family_id is not None and auth.family_mail_limiter.is_blocked(str(family_id)))


def check_verification_caps(email: str, family_id: Optional[int]) -> None:
    if verification_capped(email, family_id):
        raise HTTPException(status_code=429, detail="Too many confirmation emails were sent. Please try again in an hour.")


def send_verification(background: BackgroundTasks, user: models.User) -> None:
    auth.recipient_mail_limiter.hit(user.email.lower())
    if user.family_id is not None:
        auth.family_mail_limiter.hit(str(user.family_id))
    background.add_task(mailer.send_verification, user.email, user.full_name, auth.create_verify_token(user.id, user.token_version, user.email))


def notify_assigned(background: BackgroundTasks, db: Session, child_ids, task: models.Task, parent: models.User, your_turn: bool = False) -> None:
    your_turn = your_turn or task.task_type == models.TaskType.rotating
    if your_turn:
        crud.notify(db, child_ids, "your_turn", "It's your turn! 🔄", task.title, sender_id=parent.id, task_id=task.id)
    else:
        crud.notify(db, child_ids, "mission_assigned", "New mission 🎯", f"{crud.display_name(parent)} gave you: {task.title}", sender_id=parent.id, task_id=task.id)
    for child_id in child_ids:
        child = crud.get_user(db, child_id)
        if can_mail(child):
            background.add_task(mailer.send_task_assigned, child.email, child.full_name, task.title, crud.display_name(parent), your_turn)
        if your_turn:
            background.add_task(push.notify, child.id, "It's your turn! 🔄", task.title, "/child")
        else:
            background.add_task(push.notify, child.id, "New mission! 🎯", f"{crud.display_name(parent)} gave you: {task.title}", "/child")


def notify_completed(background: BackgroundTasks, db: Session, task: models.Task, child: models.User) -> None:
    parents = crud.family_parents(db, task.creator.family_id)
    crud.notify(db, [p.id for p in parents], "mission_done", "Mission done 🎉", f"{crud.display_name(child)} finished {task.title}", sender_id=child.id, task_id=task.id)
    for parent in parents:
        if parent.email_mission_done and can_mail(parent):
            background.add_task(mailer.send_task_completed, parent.email, parent.full_name, task.title, crud.display_name(child))
    creator = task.creator
    background.add_task(push.notify, creator.id, "Mission done! 🎉", f"{crud.display_name(child)} finished {task.title}", "/parent")


def notify_approval_requested(background: BackgroundTasks, db: Session, task: models.Task, child: models.User, occurrence: Optional[models.TaskOccurrence] = None) -> None:
    parents = crud.family_parents(db, task.creator.family_id)
    crud.notify(
        db,
        [p.id for p in parents],
        "approval_request",
        "Approval needed 👀",
        f"{crud.display_name(child)} finished {task.title}",
        sender_id=child.id,
        task_id=task.id,
        occurrence_id=occurrence and occurrence.id,
    )
    for parent in parents:
        if parent.email_approval_requests and can_mail(parent):
            background.add_task(mailer.send_approval_request, parent.email, parent.full_name, crud.display_name(child), task.title)
    creator = task.creator
    background.add_task(push.notify, creator.id, "Approval needed 👀", f"{crud.display_name(child)} finished {task.title}", "/parent")


def notify_decided(db: Session, task: models.Task, child_id: int, parent: models.User, approved: bool) -> None:
    if approved:
        crud.notify(db, [child_id], "approved", "Approved! ✅", f"{crud.display_name(parent)} approved {task.title}", sender_id=parent.id, task_id=task.id)
    else:
        crud.notify(db, [child_id], "declined", "Mission sent back", f"{crud.display_name(parent)} asked you to try {task.title} again.", sender_id=parent.id, task_id=task.id)


def notify_allowance(background: BackgroundTasks, db: Session, child: models.User) -> None:
    """Tell the kid and their parents when the coins reach the allowance target: once per period."""
    if not crud.allowance_newly_earned(db, child):
        return
    parents = crud.family_parents(db, child.family_id)
    name = crud.display_name(child)
    crud.notify(
        db,
        [child.id, *(p.id for p in parents)],
        "allowance_earned",
        "Allowance goal reached! 🏆",
        f"{name} reached their goal of {child.allowance_target} coins this {child.allowance_period}.",
    )
    crud.pay_allowance(db, child)
    for parent in parents:
        if parent.email_allowance and can_mail(parent):
            background.add_task(mailer.send_allowance_earned, parent.email, parent.full_name, name, child.allowance_target, child.allowance_period)


def approve_assignment(background: BackgroundTasks, db: Session, assignment: models.TaskAssignment, parent: models.User) -> None:
    """A parent approves what a child says they did: stars, the kid's note, the next turn and the allowance check."""
    task, child = assignment.task, assignment.child
    next_child_id = crud.complete_assignment(db, assignment, approved=True)
    notify_decided(db, task, child.id, parent, approved=True)
    if next_child_id:
        notify_assigned(background, db, [next_child_id], task, parent, your_turn=True)
    notify_allowance(background, db, child)


def reject_assignment(db: Session, assignment: models.TaskAssignment, parent: models.User) -> None:
    crud.reject_assignment(db, assignment)
    notify_decided(db, assignment.task, assignment.child_id, parent, approved=False)


def approve_occurrence_of_child(background: BackgroundTasks, db: Session, occurrence: models.TaskOccurrence, parent: models.User) -> None:
    child = crud.get_user(db, occurrence.completed_by)
    task = occurrence.task
    crud.complete_occurrence(db, occurrence, child.id, approved=True)
    notify_decided(db, task, child.id, parent, approved=True)
    notify_allowance(background, db, child)


def reject_occurrence_of_child(db: Session, occurrence: models.TaskOccurrence, parent: models.User) -> None:
    child_id = occurrence.completed_by
    crud.reject_occurrence(db, occurrence)
    notify_decided(db, occurrence.task, child_id, parent, approved=False)


def fulfill_and_tell(db: Session, redemption: models.Redemption, parent: models.User) -> models.Redemption:
    """Mark a reward as given. The kid is told once, however many times this is asked."""
    was_fulfilled = redemption.status == models.RedemptionStatus.fulfilled
    fulfilled = crud.fulfill_redemption(db, redemption)
    if not was_fulfilled:
        crud.notify(db, [fulfilled.child_id], "reward_decision", "Reward ready! 🎉", f"{fulfilled.reward_name} is all set. Enjoy!", sender_id=parent.id, reward_id=fulfilled.reward_id)
    return fulfilled


def validate_task(db: Session, task_type: str, recurrence, assignee_ids: list[int], family_id: int) -> None:
    error = crud.task_shape_error(task_type, recurrence, assignee_ids)
    if error is None and not crud.all_children(db, assignee_ids, family_id):
        error = "Tasks can only be assigned to child accounts"
    if error:
        raise HTTPException(status_code=400, detail=error)


def waiting_assignment(task: models.Task, child_id: int) -> models.TaskAssignment:
    assignment = next((a for a in task.assignments if a.child_id == child_id and a.awaiting_approval), None)
    if assignment is None:
        raise HTTPException(status_code=400, detail="Nothing is waiting for approval from this child")
    return assignment


def family_for_new_user(db: Session, user_in: schemas.UserCreate) -> Optional[int]:
    """Admins have no family. Children join one. A parent without a family gets a new one."""
    if user_in.role == models.UserRole.admin:
        if user_in.family_id is not None:
            raise HTTPException(status_code=400, detail="Admins do not belong to a family")
        return None
    if user_in.family_id is not None:
        if not crud.get_family(db, user_in.family_id):
            raise HTTPException(status_code=400, detail="Family not found")
        return user_in.family_id
    if user_in.role == models.UserRole.child:
        raise HTTPException(status_code=400, detail="Children need a family")
    return crud.create_family(db, f"{user_in.full_name or user_in.email}'s family").id


# ---------------------------------------------------------------- health & auth


@app.get("/api/health", response_model=schemas.Health)
def health(db: Session = Depends(deps.get_db)):
    db.execute(text("SELECT 1"))
    return {"status": "ok", "version": __version__, "environment": os.getenv("APP_ENV", "development")}


@app.post("/api/token", response_model=schemas.Token)
def login_for_access_token(request: Request, form_data: Annotated[schemas.LoginForm, Form()], db: Session = Depends(deps.get_db)):
    ip = deps.client_ip(request)
    wait = auth.login_ip_limiter.retry_after(ip)
    identifier = form_data.username.strip()
    user = crud.get_user_by_identifier(db, identifier)
    # One key per account, however it is typed (email or username); unknown names are kept only as a short hash.
    key = f"user:{user.id}" if user else "unknown:" + hashlib.sha256(identifier.lower().encode()).hexdigest()[:16]
    wait = wait or auth.login_limiter.retry_after(key)
    if wait:
        raise HTTPException(status_code=429, detail=f"Too many attempts. Please wait {wait} seconds and try again.", headers={"Retry-After": str(wait)})
    if not crud.check_password(db, user, form_data.password):
        auth.login_limiter.hit(key)
        auth.login_ip_limiter.hit(ip)
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Incorrect user or password")
    auth.login_limiter.reset(key)
    if not user.email_verified:
        raise HTTPException(status_code=403, detail="Please confirm your email first. Check your inbox for the link.")
    return token_for(user)


@app.post("/api/auth/signup", response_model=schemas.Message)
def signup(body: schemas.SignupRequest, background: BackgroundTasks, db: Session = Depends(deps.get_db)):
    if auth.signup_limiter.is_blocked("global"):
        raise HTTPException(status_code=429, detail="Too many new families right now. Please try again later.")
    if crud.find_identity_conflict(db, body.email, body.username):
        raise HTTPException(status_code=400, detail="Email or username already registered")
    check_verification_caps(body.email, None)
    auth.signup_limiter.hit("global")
    family = crud.create_family(db, body.family_name)
    user = crud.add_user(
        db,
        email=body.email,
        username=body.username,
        full_name=body.full_name,
        password=body.password,
        role=models.UserRole.parent,
        avatar=body.avatar,
        family_id=family.id,
        email_verified=False,
    )
    send_verification(background, user)
    return {"message": f"We sent a link to {user.email}. Open it to finish signing up."}


@app.post("/api/auth/join", response_model=schemas.Message)
def join_family(body: schemas.JoinRequest, request: Request, background: BackgroundTasks, db: Session = Depends(deps.get_db)):
    ip = deps.client_ip(request)
    if auth.join_limiter.is_blocked(ip):
        raise HTTPException(status_code=429, detail="Too many attempts to join a family. Please try again later.", headers={"Retry-After": str(auth.join_limiter.retry_after(ip))})
    auth.join_limiter.hit(ip)
    family = crud.get_family_by_code(db, body.invite_code)
    if family is None:
        raise HTTPException(status_code=400, detail="This invite code is not valid.")
    if crud.find_identity_conflict(db, body.email, body.username):
        raise HTTPException(status_code=400, detail="Email or username already registered")
    if body.email:
        check_verification_caps(body.email, family.id)
    user = crud.add_user(
        db,
        email=body.email,
        username=body.username,
        full_name=body.full_name,
        password=body.password,
        role=models.UserRole(body.role),
        family_id=family.id,
        avatar=body.avatar,
        email_verified=body.email is None,
    )
    if body.email is None:
        return {"message": "Your account is ready. Sign in with your username."}
    send_verification(background, user)
    return {"message": f"We sent a link to {user.email}. Open it to finish signing up."}


@app.post("/api/auth/forgot-password", response_model=schemas.Message)
def forgot_password(body: schemas.ForgotPasswordRequest, background: BackgroundTasks, db: Session = Depends(deps.get_db)):
    key = body.email.lower()
    user = crud.get_user_by_email(db, body.email)
    if user and not auth.password_reset_limiter.is_blocked(key):
        auth.password_reset_limiter.hit(key)
        token = auth.create_reset_token(user.id, user.token_version)
        background.add_task(mailer.send_password_reset, user.email, user.full_name, token)
    # Same answer either way so the endpoint cannot be used to discover accounts.
    return {"message": "If that account exists, a reset link is on its way."}


@app.post("/api/auth/reset-password", response_model=schemas.Message)
def reset_password_with_token(body: schemas.ResetPasswordRequest, db: Session = Depends(deps.get_db)):
    invalid = HTTPException(status_code=400, detail="This reset link is invalid or has expired.")
    try:
        payload = auth.decode_token(body.token, "reset")
        user = crud.get_user(db, int(payload["sub"]))
    except (jwt.PyJWTError, KeyError, ValueError):
        raise invalid
    if user is None or payload.get("ver") != user.token_version:
        raise invalid
    # Following the reset link proves the person owns the inbox.
    crud.mark_verified(user)
    crud.set_password(db, user, body.new_password)
    return {"message": "Password updated. You can sign in now."}


@app.post("/api/auth/verify-email", response_model=schemas.Message)
def verify_email(body: schemas.TokenRequest, background: BackgroundTasks, db: Session = Depends(deps.get_db)):
    invalid = HTTPException(status_code=400, detail="This link is invalid or has expired.")
    try:
        payload = auth.decode_token(body.token, "verify")
        user = crud.get_user(db, int(payload["sub"]))
    except (jwt.PyJWTError, KeyError, ValueError):
        raise invalid
    if user is None or payload.get("ver") != user.token_version or not user.email or payload.get("em") != auth.email_claim(user.email):
        raise invalid  # the link was made for another address, e.g. the one the account had before
    if not user.email_verified:
        crud.mark_verified(user)
        db.commit()
        background.add_task(mailer.send_welcome, user.email, user.full_name, user.role.value)
    return {"message": "Your email is confirmed. You can sign in now."}


@app.post("/api/auth/resend-verification", response_model=schemas.Message)
def resend_verification(body: schemas.EmailRequest, background: BackgroundTasks, db: Session = Depends(deps.get_db)):
    key = body.email.lower()
    user = crud.get_user_by_email(db, body.email)
    if user and not user.email_verified and not auth.verification_limiter.is_blocked(key) and not verification_capped(user.email, user.family_id):
        auth.verification_limiter.hit(key)
        send_verification(background, user)
    # Same answer either way so the endpoint cannot be used to discover accounts.
    return {"message": "If that account needs confirming, a new link is on its way."}


@app.get("/api/me", response_model=schemas.MeRead)
def read_current_user(current_user: models.User = Depends(deps.get_current_user)):
    me = schemas.MeRead.model_validate(current_user)
    me.family_photo = current_user.family.avatar_photo if current_user.family else None
    me.is_family_owner = crud.is_family_owner(current_user)
    return me


@app.put("/api/me/photo", response_model=schemas.UserRead)
def upload_photo(body: schemas.PhotoUpload, current_user: models.User = Depends(deps.get_current_user), db: Session = Depends(deps.get_db)):
    current_user.avatar_photo = body.data_url
    db.commit()
    db.refresh(current_user)
    return current_user


@app.post("/api/me/photo/convert")
async def convert_photo(request: Request, user: models.User = Depends(deps.get_current_user)):
    """Turn a JPEG, PNG, WebP or HEIC picture into a JPEG of at most 1024 px. The body is the raw picture.
    Answers 429 when this user converted 10 pictures in the last hour or the converter is busy."""
    if auth.photo_limiter.is_blocked(str(user.id)):
        raise HTTPException(status_code=429, detail="You have converted a lot of photos. Try again in a while.", headers={"Retry-After": str(auth.photo_limiter.retry_after(str(user.id)))})
    auth.photo_limiter.hit(str(user.id))
    body = bytearray()
    async for chunk in request.stream():  # stop reading as soon as the limit is passed
        body += chunk
        if len(body) > photos.MAX_UPLOAD_BYTES:
            raise HTTPException(status_code=413, detail="That picture is too big. Choose one under 25 MB.")
    try:
        jpeg = await run_in_threadpool(photos.to_jpeg, bytes(body))
    except photos.ConverterBusy:
        raise HTTPException(status_code=429, detail="The photo converter is busy. Try again in a moment.", headers={"Retry-After": "5"})
    except ValueError:
        raise HTTPException(status_code=400, detail="Couldn't read that picture. Try a different one.")
    return Response(content=jpeg, media_type="image/jpeg")


@app.delete("/api/me/photo", response_model=schemas.UserRead)
def remove_photo(current_user: models.User = Depends(deps.get_current_user), db: Session = Depends(deps.get_db)):
    current_user.avatar_photo = None
    db.commit()
    db.refresh(current_user)
    return current_user


@app.post("/api/me/password", response_model=schemas.Token)
def change_password(body: schemas.PasswordChange, current_user: models.User = Depends(deps.get_current_user), db: Session = Depends(deps.get_db)):
    if not auth.verify_password(body.current_password, current_user.hashed_password):
        raise HTTPException(status_code=400, detail="Your current password is not right.")
    crud.set_password(db, current_user, body.new_password)
    # Older sessions stop working; hand back a fresh token so this browser stays signed in.
    return token_for(current_user)


def change_profile(background: BackgroundTasks, db: Session, user: models.User, changes: schemas.ProfileUpdate) -> models.User:
    """Save profile changes. A new email (a parent's or a kid's) must be confirmed before anything is mailed to it,
    and a parent must confirm it before they can sign in with it again."""
    if crud.find_identity_conflict(db, changes.email, changes.username, exclude_id=user.id):
        raise HTTPException(status_code=400, detail="Email or username already registered")
    email_changed = bool(changes.email) and changes.email.lower() != (user.email or "").lower()
    needs_confirming = email_changed and user.role != models.UserRole.admin
    if needs_confirming:
        check_verification_caps(changes.email, user.family_id)
    user = crud.update_profile(db, user, changes)
    if needs_confirming:
        crud.mark_unverified(user)
        db.commit()
        send_verification(background, user)
    return user


@app.put("/api/me/profile", response_model=schemas.UserRead)
def update_profile(background: BackgroundTasks, profile: schemas.ProfileUpdate, current_user: models.User = Depends(deps.get_current_user), db: Session = Depends(deps.get_db)):
    if current_user.role == models.UserRole.child and profile.email and profile.email.lower() != (current_user.email or "").lower():
        raise HTTPException(status_code=403, detail="Ask a parent to change your email.")
    return change_profile(background, db, current_user, profile)


# ---------------------------------------------------------------- family


def family_view(db: Session, family: models.Family) -> dict:
    return {
        "id": family.id,
        "name": family.name,
        "invite_code": family.invite_code,
        "owner_id": family.owner_id,
        "avatar_photo": family.avatar_photo,
        "members": crud.family_members(db, family.id),
    }


@app.get("/api/family", response_model=schemas.FamilyView)
def read_family(current_user: models.User = Depends(Parent), db: Session = Depends(deps.get_db)):
    return family_view(db, crud.get_family(db, current_user.family_id))


@app.put("/api/parent/family/photo", response_model=schemas.FamilyView)
def upload_family_photo(body: schemas.PhotoUpload, current_user: models.User = Depends(Parent), db: Session = Depends(deps.get_db)):
    family = crud.get_family(db, current_user.family_id)
    family.avatar_photo = body.data_url
    db.commit()
    return family_view(db, family)


@app.delete("/api/parent/family/photo", response_model=schemas.FamilyView)
def remove_family_photo(current_user: models.User = Depends(Parent), db: Session = Depends(deps.get_db)):
    family = crud.get_family(db, current_user.family_id)
    family.avatar_photo = None
    db.commit()
    return family_view(db, family)


def require_owner(user: models.User) -> None:
    if not crud.is_family_owner(user):
        raise HTTPException(status_code=403, detail="Only the family owner can do this.")


@app.post("/api/parent/family/invite-code/regenerate", response_model=schemas.FamilyView)
def regenerate_invite_code(current_user: models.User = Depends(Parent), db: Session = Depends(deps.get_db)):
    """Owner only. The old code stops working at once."""
    require_owner(current_user)
    return family_view(db, crud.regenerate_invite_code(db, crud.get_family(db, current_user.family_id)))


@app.post("/api/parent/family/reset", response_model=schemas.Message)
def reset_family(body: schemas.FamilyReset, current_user: models.User = Depends(Parent), db: Session = Depends(deps.get_db)):
    require_owner(current_user)
    key = str(current_user.id)
    if auth.reset_password_limiter.is_blocked(key):
        raise HTTPException(status_code=429, detail="Too many wrong passwords. Please wait a few minutes and try again.", headers={"Retry-After": str(auth.reset_password_limiter.retry_after(key))})
    if not crud.check_password(db, current_user, body.password):
        auth.reset_password_limiter.hit(key)
        raise HTTPException(status_code=403, detail="Wrong password.")
    family = crud.get_family(db, current_user.family_id)
    if body.confirm != family.name:
        raise HTTPException(status_code=400, detail="Type the family name exactly to reset it.")
    crud.reset_family(db, family)
    return {"message": "Family reset. Missions, rewards, stars, coins, money, investments, ideas and announcements are cleared."}


# ---------------------------------------------------------------- admin


@app.post("/api/admin/users", response_model=schemas.UserRead)
def create_user(user_in: schemas.UserCreate, background: BackgroundTasks, current_user: models.User = Depends(Admin), db: Session = Depends(deps.get_db)):
    if crud.find_identity_conflict(db, user_in.email, user_in.username):
        raise HTTPException(status_code=400, detail="Email or username already registered")
    family_id = family_for_new_user(db, user_in)
    user = crud.add_user(
        db,
        email=user_in.email,
        username=user_in.username,
        full_name=user_in.full_name,
        password=user_in.password,
        role=user_in.role,
        family_id=family_id,
        avatar=user_in.avatar,
    )
    if user.email:
        background.add_task(mailer.send_welcome, user.email, user.full_name, user.role.value)
    return user


@app.get("/api/admin/users", response_model=list[schemas.UserRead])
def list_users(current_user: models.User = Depends(Admin), db: Session = Depends(deps.get_db)):
    return crud.get_users(db)


@app.get("/api/admin/families", response_model=list[schemas.FamilySummary])
def list_families(current_user: models.User = Depends(Admin), db: Session = Depends(deps.get_db)):
    return crud.family_summaries(db)


@app.put("/api/admin/users/{user_id}", response_model=schemas.UserRead)
def update_user(user_id: int, user_update: schemas.UserUpdate, current_user: models.User = Depends(Admin), db: Session = Depends(deps.get_db)):
    user = crud.get_user(db, user_id)
    if not user:
        raise not_found("User not found")
    if crud.find_identity_conflict(db, user_update.email, user_update.username, exclude_id=user.id):
        raise HTTPException(status_code=400, detail="Email or username already registered")
    if user.id == current_user.id and user_update.role not in (None, schemas.UserRole.admin):
        raise HTTPException(status_code=400, detail="You cannot remove your own admin role")
    return crud.update_user(db, user, user_update)


def refuse_last_parent(db: Session, user: models.User) -> None:
    """A family that still has members must keep a parent: its missions and money need someone to run them."""
    if user.role == models.UserRole.parent and user.family_id and len(crud.family_parents(db, user.family_id)) == 1 and len(crud.family_members(db, user.family_id)) > 1:
        raise HTTPException(status_code=400, detail="This is the last parent of a family that still has members. Add another parent first.")


@app.delete("/api/admin/users/{user_id}", response_model=schemas.Message)
def delete_user(user_id: int, current_user: models.User = Depends(Admin), db: Session = Depends(deps.get_db)):
    user = crud.get_user(db, user_id)
    if not user:
        raise not_found("User not found")
    if user.id == current_user.id:
        raise HTTPException(status_code=400, detail="Cannot delete yourself")
    refuse_last_parent(db, user)
    crud.delete_user(db, user)
    return {"message": "User deleted"}


@app.post("/api/admin/reset-password", response_model=schemas.Message)
def admin_reset_password(body: schemas.AdminPasswordReset, current_user: models.User = Depends(Admin), db: Session = Depends(deps.get_db)):
    user = crud.get_user_by_email(db, body.email)
    if not user:
        raise not_found("User not found")
    crud.set_password(db, user, body.new_password)
    return {"message": "Password reset successfully"}


# ---------------------------------------------------------------- parent: children


@app.get("/api/parent/children", response_model=list[schemas.UserRead])
def list_children(current_user: models.User = Depends(Parent), db: Session = Depends(deps.get_db)):
    return crud.get_children(db, current_user.family_id)


@app.post("/api/parent/children", response_model=schemas.UserRead)
def create_child(child_in: schemas.ChildCreate, background: BackgroundTasks, current_user: models.User = Depends(Parent), db: Session = Depends(deps.get_db)):
    if crud.find_identity_conflict(db, child_in.email, child_in.username):
        raise HTTPException(status_code=400, detail="Email or username already registered")
    if child_in.email:
        check_verification_caps(child_in.email, current_user.family_id)
    child = crud.add_user(
        db,
        email=child_in.email,
        username=child_in.username,
        full_name=child_in.full_name,
        password=child_in.password,
        role=models.UserRole.child,
        family_id=current_user.family_id,
        avatar=child_in.avatar,
        color=child_in.color,
        email_verified=child_in.email is None,
    )
    if child.email:
        send_verification(background, child)  # the welcome follows once they confirm it
    elif can_mail(current_user):
        background.add_task(mailer.send_welcome, current_user.email, child.full_name, "child")
    return child


# ---------------------------------------------------------------- parent: tasks


@app.post("/api/parent/tasks", response_model=schemas.TaskRead)
def create_task(task_in: schemas.TaskCreate, background: BackgroundTasks, current_user: models.User = Depends(Parent), db: Session = Depends(deps.get_db)):
    if not crud.get_children(db, current_user.family_id):
        raise HTTPException(status_code=400, detail="Add a kid before creating missions.")
    validate_task(db, task_in.task_type, task_in.recurrence, task_in.assignee_ids, current_user.family_id)
    task = crud.create_task(db, task_in, current_user.id)
    notify_assigned(background, db, [a.child_id for a in task.assignments if a.is_active], task, current_user)
    return task


@app.get("/api/parent/tasks", response_model=list[schemas.TaskRead])
def list_parent_tasks(status: str | None = None, child_id: int | None = None, current_user: models.User = Depends(Parent), db: Session = Depends(deps.get_db)):
    return crud.refresh_tasks(db, crud.get_tasks_for_family(db, current_user.family_id, status=status, child_id=child_id))


@app.get("/api/parent/summary", response_model=schemas.ParentSummary)
def parent_summary(current_user: models.User = Depends(Parent), db: Session = Depends(deps.get_db)):
    return crud.family_summary(db, crud.get_family(db, current_user.family_id))


@app.get("/api/parent/tasks/stats", response_model=schemas.ParentStats)
def parent_task_stats(current_user: models.User = Depends(Parent), db: Session = Depends(deps.get_db)):
    return crud.get_completion_stats(db, current_user.family_id)


@app.get("/api/parent/tasks/{task_id}/log", response_model=list[schemas.TaskEventRead])
def get_task_logs(task_id: int, current_user: models.User = Depends(Parent), db: Session = Depends(deps.get_db)):
    owned_task(db, task_id, current_user)
    return crud.get_task_events(db, task_id)


@app.put("/api/parent/tasks/{task_id}", response_model=schemas.TaskRead)
def update_task(task_id: int, task_update: schemas.TaskUpdate, background: BackgroundTasks, current_user: models.User = Depends(Parent), db: Session = Depends(deps.get_db)):
    task = owned_task(db, task_id, current_user)
    fields = task_update.model_dump(exclude_unset=True)
    assignee_ids = fields.get("assignee_ids")
    if assignee_ids is None:
        assignee_ids = [a.child_id for a in task.assignments]
    validate_task(db, fields.get("task_type", task.task_type), fields.get("recurrence", task.recurrence), assignee_ids, current_user.family_id)
    added = crud.update_task(db, task, task_update)
    notify_assigned(background, db, [a.child_id for a in task.assignments if a.child_id in added and a.is_active], task, current_user)
    return task


@app.delete("/api/parent/tasks/{task_id}", response_model=schemas.Message)
def delete_task(task_id: int, current_user: models.User = Depends(Parent), db: Session = Depends(deps.get_db)):
    crud.delete_task(db, owned_task(db, task_id, current_user))
    return {"message": "Task deleted"}


@app.post("/api/parent/tasks/{task_id}/advance", response_model=schemas.TaskRead)
def advance_rotating_task(task_id: int, background: BackgroundTasks, current_user: models.User = Depends(Parent), db: Session = Depends(deps.get_db)):
    task = owned_task(db, task_id, current_user)
    if task.task_type != models.TaskType.rotating:
        raise HTTPException(status_code=400, detail="Only rotating tasks can be advanced")
    next_child_id = crud.advance_rotating_task(db, task)
    notify_assigned(background, db, [next_child_id], task, current_user, your_turn=True)
    return task


@app.post("/api/parent/tasks/{task_id}/approve", response_model=schemas.TaskRead)
def approve_task(task_id: int, body: schemas.ChildRef, background: BackgroundTasks, current_user: models.User = Depends(Parent), db: Session = Depends(deps.get_db)):
    task = owned_task(db, task_id, current_user)
    approve_assignment(background, db, waiting_assignment(task, body.child_id), current_user)
    return task


@app.post("/api/parent/tasks/{task_id}/reject", response_model=schemas.TaskRead)
def reject_task(task_id: int, body: schemas.ChildRef, current_user: models.User = Depends(Parent), db: Session = Depends(deps.get_db)):
    task = owned_task(db, task_id, current_user)
    reject_assignment(db, waiting_assignment(task, body.child_id), current_user)
    return task


@app.post("/api/parent/occurrences/{occurrence_id}/approve", response_model=schemas.OccurrenceRead)
def approve_occurrence(occurrence_id: int, background: BackgroundTasks, current_user: models.User = Depends(Parent), db: Session = Depends(deps.get_db)):
    occurrence = owned_occurrence(db, occurrence_id, current_user)
    if not occurrence.awaiting_approval:
        raise HTTPException(status_code=400, detail="Nothing is waiting for approval")
    approve_occurrence_of_child(background, db, occurrence, current_user)
    return occurrence


@app.post("/api/parent/occurrences/{occurrence_id}/reject", response_model=schemas.OccurrenceRead)
def reject_occurrence(occurrence_id: int, current_user: models.User = Depends(Parent), db: Session = Depends(deps.get_db)):
    occurrence = owned_occurrence(db, occurrence_id, current_user)
    if not occurrence.awaiting_approval:
        raise HTTPException(status_code=400, detail="Nothing is waiting for approval")
    reject_occurrence_of_child(db, occurrence, current_user)
    return occurrence


@app.get("/api/parent/week", response_model=schemas.WeekView)
def parent_week(start: date | None = None, current_user: models.User = Depends(Parent), db: Session = Depends(deps.get_db)):
    first_day = start or utcnow().date()
    begin = datetime.combine(first_day, time.min, tzinfo=timezone.utc)
    return {"start": first_day.isoformat(), "days": crud.week_view(db, current_user.family_id, begin)}


# ---------------------------------------------------------------- parent: rewards


def owned_member(db: Session, member_id: int, parent: models.User, for_parents: bool = False) -> models.User:
    """Another member of the parent's family. Admins and the parent themself are not managed here.
    With `for_parents`, another parent is only handed to the family owner."""
    member = crud.get_user(db, member_id)
    if not member or member.family_id != parent.family_id or member.role == models.UserRole.admin or member.id == parent.id:
        raise not_found("Member not found")
    if for_parents and member.role == models.UserRole.parent:
        require_owner(parent)
    return member


@app.post("/api/parent/parents", response_model=schemas.UserRead)
def add_parent(body: schemas.ParentCreate, background: BackgroundTasks, current_user: models.User = Depends(Parent), db: Session = Depends(deps.get_db)):
    if crud.find_identity_conflict(db, body.email, body.username):
        raise HTTPException(status_code=400, detail="Email or username already registered")
    check_verification_caps(body.email, current_user.family_id)
    parent = crud.add_user(
        db,
        email=body.email,
        username=body.username,
        full_name=body.full_name,
        password=body.password,
        role=models.UserRole.parent,
        family_id=current_user.family_id,
        avatar=body.avatar,
        email_verified=False,
    )
    send_verification(background, parent)
    return parent


@app.put("/api/parent/members/{member_id}", response_model=schemas.UserRead)
def update_member(member_id: int, background: BackgroundTasks, changes: schemas.ProfileUpdate, current_user: models.User = Depends(Parent), db: Session = Depends(deps.get_db)):
    return change_profile(background, db, owned_member(db, member_id, current_user, for_parents=True), changes)


@app.put("/api/parent/members/{member_id}/password", response_model=schemas.Message)
def reset_member_password(member_id: int, body: schemas.MemberPasswordReset, current_user: models.User = Depends(Parent), db: Session = Depends(deps.get_db)):
    """A parent sets a new password for a kid, who may have no email to use the reset link. Signs the kid out elsewhere."""
    member = owned_member(db, member_id, current_user)
    if member.role != models.UserRole.child:
        raise HTTPException(status_code=400, detail="Only a kid's password can be reset here.")
    crud.set_password(db, member, body.password)
    return {"message": f"{crud.display_name(member)}'s password was changed."}


@app.delete("/api/parent/members/{member_id}", response_model=schemas.Message)
def remove_member(member_id: int, current_user: models.User = Depends(Parent), db: Session = Depends(deps.get_db)):
    crud.delete_user(db, owned_member(db, member_id, current_user, for_parents=True))
    return {"message": "Family member removed."}


@app.get("/api/parent/rewards", response_model=list[schemas.RewardRead])
def list_rewards(current_user: models.User = Depends(Parent), db: Session = Depends(deps.get_db)):
    return crud.list_rewards(db, current_user.family_id)


@app.post("/api/parent/rewards", response_model=schemas.RewardRead)
def create_reward(data: schemas.RewardCreate, current_user: models.User = Depends(Parent), db: Session = Depends(deps.get_db)):
    return crud.create_reward(db, current_user.family_id, data)


@app.put("/api/parent/rewards/{reward_id}", response_model=schemas.RewardRead)
def update_reward(reward_id: int, data: schemas.RewardUpdate, current_user: models.User = Depends(Parent), db: Session = Depends(deps.get_db)):
    return crud.update_reward(db, owned_reward(db, reward_id, current_user), data)


@app.delete("/api/parent/rewards/{reward_id}", response_model=schemas.Message)
def delete_reward(reward_id: int, current_user: models.User = Depends(Parent), db: Session = Depends(deps.get_db)):
    crud.delete_reward(db, owned_reward(db, reward_id, current_user))
    return {"message": "Reward deleted"}


@app.get("/api/parent/redemptions", response_model=list[schemas.RedemptionRead])
def list_family_redemptions(current_user: models.User = Depends(Parent), db: Session = Depends(deps.get_db)):
    return crud.list_redemptions(db, family_id=current_user.family_id)


@app.post("/api/parent/redemptions/{redemption_id}/fulfill", response_model=schemas.RedemptionRead)
def fulfill_redemption(redemption_id: int, current_user: models.User = Depends(Parent), db: Session = Depends(deps.get_db)):
    redemption = crud.get_redemption(db, redemption_id)
    if not redemption or redemption.child.family_id != current_user.family_id:
        raise not_found("Redemption not found")
    return fulfill_and_tell(db, redemption, current_user)


# ---------------------------------------------------------------- shared task endpoints


@app.post("/api/tasks/{task_id}/status", response_model=schemas.Message)
def update_task_status(task_id: int, status_update: schemas.TaskStatusUpdate, current_user: models.User = Depends(deps.get_current_user), db: Session = Depends(deps.get_db)):
    task = visible_task(db, task_id, current_user)
    if task.task_type == models.TaskType.rotating and status_update.status == schemas.TaskStatus.completed:
        raise HTTPException(status_code=400, detail="Turn-taking tasks pass from child to child instead of finishing")
    if current_user.role == models.UserRole.child:
        assignment = next(a for a in task.assignments if a.child_id == current_user.id)
        if status_update.status == schemas.TaskStatus.completed:
            raise HTTPException(status_code=400, detail="Use the complete action to finish a task")
        if task.task_type == models.TaskType.rotating and not assignment.is_active:
            raise HTTPException(status_code=400, detail="This task is not active for you yet")
        # The status is shared by everyone the task is given to: a kid may only start it.
        if status_update.status != schemas.TaskStatus.in_progress or task.status != models.TaskStatus.pending:
            raise HTTPException(status_code=403, detail="Only a parent can change the status of this task.")
    crud.update_task_status(db, task, models.TaskStatus(status_update.status))
    return {"message": "Task status updated"}


@app.get("/api/tasks/{task_id}/occurrences", response_model=list[schemas.OccurrenceRead])
def get_task_occurrences(task_id: int, current_user: models.User = Depends(deps.get_current_user), db: Session = Depends(deps.get_db)):
    task = visible_task(db, task_id, current_user)
    crud.refresh_tasks(db, [task])
    return task.occurrences


@app.put("/api/occurrences/{occurrence_id}/status", response_model=schemas.OccurrenceRead)
def update_occurrence_status(occurrence_id: int, status_update: schemas.TaskStatusUpdate, current_user: models.User = Depends(Parent), db: Session = Depends(deps.get_db)):
    occurrence = owned_occurrence(db, occurrence_id, current_user)
    return crud.set_occurrence_status(db, occurrence, current_user.id, models.TaskStatus(status_update.status))


# ---------------------------------------------------------------- child


@app.get("/api/child/tasks", response_model=list[schemas.TaskRead])
def get_child_tasks(current_user: models.User = Depends(Child), db: Session = Depends(deps.get_db)):
    return crud.refresh_tasks(db, crud.get_tasks_for_child(db, current_user.id))


@app.get("/api/child/summary", response_model=schemas.ChildSummary)
def child_summary(current_user: models.User = Depends(Child), db: Session = Depends(deps.get_db)):
    return crud.child_summary(db, current_user)


@app.get("/api/child/stats", response_model=schemas.ChildStats)
def get_child_stats(current_user: models.User = Depends(Child), db: Session = Depends(deps.get_db)):
    return crud.get_child_stats(db, current_user.id)


@app.post("/api/child/tasks/{task_id}/complete", response_model=schemas.Message)
def complete_task(task_id: int, background: BackgroundTasks, current_user: models.User = Depends(Child), db: Session = Depends(deps.get_db)):
    task = visible_task(db, task_id, current_user)
    assignment = next(a for a in task.assignments if a.child_id == current_user.id)
    if task.task_type == models.TaskType.rotating and not assignment.is_active:
        raise HTTPException(status_code=400, detail="This task is not active for you yet")
    if assignment.completed:
        return {"message": "Task already completed"}
    if task.task_type == models.TaskType.recurring:
        raise HTTPException(status_code=400, detail="Complete today's occurrence of a recurring task instead")
    if task.requires_approval:
        if assignment.awaiting_approval:
            return {"message": "Already waiting for your parent to approve"}
        crud.request_assignment_approval(db, assignment)
        notify_approval_requested(background, db, task, current_user)
        return {"message": "Sent to your parent to approve"}
    next_child_id = crud.complete_assignment(db, assignment)
    notify_completed(background, db, task, current_user)
    if next_child_id:
        notify_assigned(background, db, [next_child_id], task, task.creator, your_turn=True)
    notify_allowance(background, db, current_user)
    return {"message": "Task marked completed"}


@app.post("/api/occurrences/{occurrence_id}/complete", response_model=schemas.OccurrenceRead)
def complete_occurrence(occurrence_id: int, background: BackgroundTasks, current_user: models.User = Depends(Child), db: Session = Depends(deps.get_db)):
    occurrence = crud.get_occurrence(db, occurrence_id)
    if not occurrence:
        raise not_found("Occurrence not found")
    task = visible_task(db, occurrence.task_id, current_user)
    if task.requires_approval:
        if occurrence.status != models.TaskStatus.completed and not occurrence.awaiting_approval:
            crud.request_occurrence_approval(db, occurrence, current_user.id)
            notify_approval_requested(background, db, task, current_user, occurrence)
        return occurrence
    if crud.complete_occurrence(db, occurrence, current_user.id):
        notify_completed(background, db, task, current_user)
        notify_allowance(background, db, current_user)
    return occurrence


@app.get("/api/child/rewards", response_model=list[schemas.RewardRead])
def child_rewards(current_user: models.User = Depends(Child), db: Session = Depends(deps.get_db)):
    return crud.list_rewards(db, current_user.family_id, active_only=True)


@app.post("/api/child/rewards/{reward_id}/redeem", response_model=schemas.RedemptionRead)
def redeem_reward(reward_id: int, background: BackgroundTasks, current_user: models.User = Depends(Child), db: Session = Depends(deps.get_db)):
    reward = crud.get_reward(db, reward_id)
    if not reward or reward.family_id != current_user.family_id or not reward.active:
        raise not_found("Reward not found")
    crud.lock_user(db, current_user.id)  # two requests at once must not both see the same balance
    if crud.get_child_stats(db, current_user.id)["balance"] < reward.cost:
        raise HTTPException(status_code=400, detail="Not enough stars yet")
    redemption = crud.redeem(db, current_user, reward)
    parents = crud.family_parents(db, current_user.family_id)
    name = crud.display_name(current_user)
    crud.notify(db, [p.id for p in parents], "reward_request", "Reward wanted 🎁", f"{name} wants {redemption.reward_name}", sender_id=current_user.id, reward_id=redemption.reward_id, redemption_id=redemption.id)
    for parent in parents:
        if parent.email_reward_requests and can_mail(parent):
            background.add_task(mailer.send_reward_request, parent.email, parent.full_name, name, redemption.reward_name)
    return redemption


@app.get("/api/child/redemptions", response_model=list[schemas.RedemptionRead])
def child_redemptions(current_user: models.User = Depends(Child), db: Session = Depends(deps.get_db)):
    return crud.list_redemptions(db, child_id=current_user.id)


# ---------------------------------------------------------------- reminders (called by the server's cron job)


def remind_child(child: models.User, title: str) -> bool:
    """Email the reminder. A child without a confirmed email has no inbox to reach, so the push alone counts as delivered.
    A failure for one child is logged and never stops the run for the others."""
    if not can_mail(child):
        return True
    try:
        return mailer.send_reminder(child.email, child.full_name, title)
    except Exception as exc:
        logger.error("Reminder for child %s failed: %s", child.id, type(exc).__name__)
        return False


@app.post("/api/internal/reminders", response_model=schemas.Message)
def send_reminders(x_reminder_token: str | None = Header(None), db: Session = Depends(deps.get_db)):
    """The hourly cron job: sends due reminders and removes sign-ups that never verified their email."""
    expected = os.getenv("REMINDER_TOKEN")
    if not expected or not secrets.compare_digest((x_reminder_token or "").encode(), expected.encode()):
        raise not_found("Not found")
    now = utcnow()
    crud.prune_unverified_users(db, now)
    for task in db.query(models.Task).filter(models.Task.task_type == models.TaskType.recurring).all():
        crud.sync_occurrences(task)
    db.commit()
    sent = 0
    reminders = []  # (child_id, task title) for every reminder that went out
    for assignment in crud.due_soon_assignments(db, now):
        if remind_child(assignment.child, assignment.task.title):
            assignment.reminded_at = now
            sent += 1
            reminders.append((assignment.child_id, assignment.task.title))
    for occurrence in crud.open_occurrences(db, now):
        results = [remind_child(a.child, occurrence.task.title) for a in occurrence.task.assignments]
        sent += sum(results)
        reminders += [(a.child_id, occurrence.task.title) for a, ok in zip(occurrence.task.assignments, results) if ok]
        if any(results):
            occurrence.reminded_at = now
    db.commit()
    for child_id, title in reminders:
        push.notify(child_id, "Reminder ⏰", title, "/child")
    return {"message": f"Sent {sent} reminders"}


# ---------------------------------------------------------------- push notifications


@app.get("/api/push/config", response_model=schemas.PushConfig)
def push_config(_: models.User = Depends(deps.get_current_user)):
    return {"public_key": push.public_key()}


@app.post("/api/me/push-subscriptions", response_model=schemas.Message)
def subscribe_to_push(body: schemas.PushSubscriptionIn, user: models.User = Depends(deps.get_current_user), db: Session = Depends(deps.get_db)):
    sub = db.query(models.PushSubscription).filter(models.PushSubscription.endpoint == body.endpoint).first()
    if not sub:
        sub = models.PushSubscription(endpoint=body.endpoint)
        db.add(sub)
    sub.user_id, sub.p256dh, sub.auth = user.id, body.keys.p256dh, body.keys.auth
    # A user keeps at most MAX_PUSH_DEVICES devices: the oldest ones make room for this one.
    others = db.query(models.PushSubscription).filter(models.PushSubscription.user_id == user.id, models.PushSubscription.endpoint != body.endpoint).order_by(models.PushSubscription.created_at, models.PushSubscription.id).all()
    for old in others[: max(0, len(others) - (MAX_PUSH_DEVICES - 1))]:
        db.delete(old)
    db.commit()
    return {"message": "Notifications are on for this device."}


@app.delete("/api/me/push-subscriptions", response_model=schemas.Message)
def unsubscribe_from_push(body: schemas.PushEndpoint, user: models.User = Depends(deps.get_current_user), db: Session = Depends(deps.get_db)):
    db.query(models.PushSubscription).filter(models.PushSubscription.endpoint == body.endpoint, models.PushSubscription.user_id == user.id).delete()
    db.commit()
    return {"message": "Notifications are off for this device."}


# ---------------------------------------------------------------- task bank and ideas from kids


@app.get("/api/parent/task-bank", response_model=list[str])
def task_bank(_: models.User = Depends(Parent)):
    return list(crud.TASK_BANK)


@app.post("/api/child/suggestions", response_model=schemas.SuggestionRead)
def suggest_task(body: schemas.SuggestionIn, background: BackgroundTasks, current_user: models.User = Depends(Child), db: Session = Depends(deps.get_db)):
    if db.query(models.TaskSuggestion).filter(models.TaskSuggestion.child_id == current_user.id).count() >= MAX_WAITING_IDEAS:
        raise HTTPException(status_code=400, detail=f"You already have {MAX_WAITING_IDEAS} waiting ideas.")
    suggestion = models.TaskSuggestion(family_id=current_user.family_id, child_id=current_user.id, title=body.title, description=body.description)
    db.add(suggestion)
    db.commit()
    db.refresh(suggestion)
    parents = crud.family_parents(db, current_user.family_id)
    crud.notify(db, [p.id for p in parents], "mission_idea", "New idea! 💡", f"{crud.display_name(current_user)} suggested: {body.title}", sender_id=current_user.id)
    for parent in parents:
        background.add_task(push.notify, parent.id, "New idea! 💡", f"{crud.display_name(current_user)} suggested: {body.title}", "/parent")
    return suggestion


@app.get("/api/parent/suggestions", response_model=list[schemas.SuggestionRead])
def list_suggestions(current_user: models.User = Depends(Parent), db: Session = Depends(deps.get_db)):
    return db.query(models.TaskSuggestion).filter(models.TaskSuggestion.family_id == current_user.family_id).order_by(models.TaskSuggestion.created_at.desc()).limit(crud.LIST_LIMIT).all()


def owned_suggestion(db: Session, suggestion_id: int, parent: models.User) -> models.TaskSuggestion:
    suggestion = db.get(models.TaskSuggestion, suggestion_id)
    if not suggestion or suggestion.family_id != parent.family_id:
        raise not_found("Idea not found")
    return suggestion


@app.post("/api/parent/suggestions/{suggestion_id}/approve", response_model=schemas.TaskRead)
def approve_suggestion(suggestion_id: int, background: BackgroundTasks, current_user: models.User = Depends(Parent), db: Session = Depends(deps.get_db)):
    suggestion = owned_suggestion(db, suggestion_id, current_user)
    task_in = schemas.TaskCreate(title=suggestion.title, description=suggestion.description, priority="Medium", assignee_ids=[suggestion.child_id])
    task = crud.create_task(db, task_in, current_user.id)
    notify_assigned(background, db, [suggestion.child_id], task, current_user)
    db.delete(suggestion)
    db.commit()
    return task


@app.post("/api/parent/suggestions/{suggestion_id}/decline", response_model=schemas.Message)
def decline_suggestion(suggestion_id: int, current_user: models.User = Depends(Parent), db: Session = Depends(deps.get_db)):
    db.delete(owned_suggestion(db, suggestion_id, current_user))
    db.commit()
    return {"message": "Idea declined."}


# ---------------------------------------------------------------- reward ideas and kids' reward suggestions


@app.get("/api/parent/reward-bank", response_model=list[schemas.RewardIdea])
def reward_bank(_: models.User = Depends(Parent)):
    return [{"name": name, "emoji": emoji, "cost": cost} for name, emoji, cost in crud.REWARD_BANK]


@app.post("/api/child/reward-suggestions", response_model=schemas.RewardSuggestionRead)
def suggest_reward(body: schemas.RewardSuggestionIn, background: BackgroundTasks, current_user: models.User = Depends(Child), db: Session = Depends(deps.get_db)):
    if db.query(models.RewardSuggestion).filter(models.RewardSuggestion.child_id == current_user.id).count() >= MAX_WAITING_IDEAS:
        raise HTTPException(status_code=400, detail=f"You already have {MAX_WAITING_IDEAS} waiting ideas.")
    suggestion = models.RewardSuggestion(family_id=current_user.family_id, child_id=current_user.id, name=body.name, emoji=body.emoji, cost=body.cost)
    db.add(suggestion)
    db.commit()
    db.refresh(suggestion)
    parents = crud.family_parents(db, current_user.family_id)
    crud.notify(db, [p.id for p in parents], "reward_idea", "New reward idea! 🎁", f"{crud.display_name(current_user)} wants: {body.name}", sender_id=current_user.id)
    for parent in parents:
        background.add_task(push.notify, parent.id, "New reward idea! 🎁", f"{crud.display_name(current_user)} wants: {body.name}", "/parent")
    return suggestion


@app.get("/api/parent/reward-suggestions", response_model=list[schemas.RewardSuggestionRead])
def list_reward_suggestions(current_user: models.User = Depends(Parent), db: Session = Depends(deps.get_db)):
    return db.query(models.RewardSuggestion).filter(models.RewardSuggestion.family_id == current_user.family_id).order_by(models.RewardSuggestion.created_at.desc()).limit(crud.LIST_LIMIT).all()


def owned_reward_suggestion(db: Session, suggestion_id: int, parent: models.User) -> models.RewardSuggestion:
    suggestion = db.get(models.RewardSuggestion, suggestion_id)
    if not suggestion or suggestion.family_id != parent.family_id:
        raise not_found("Reward idea not found")
    return suggestion


@app.post("/api/parent/reward-suggestions/{suggestion_id}/approve", response_model=schemas.RewardRead)
def approve_reward_suggestion(suggestion_id: int, body: schemas.RewardApprove | None = None, current_user: models.User = Depends(Parent), db: Session = Depends(deps.get_db)):
    suggestion = owned_reward_suggestion(db, suggestion_id, current_user)
    reward = crud.create_reward(db, current_user.family_id, schemas.RewardCreate(name=suggestion.name, emoji=suggestion.emoji, cost=(body and body.cost) or suggestion.cost))
    db.delete(suggestion)
    db.commit()
    return reward


@app.post("/api/parent/reward-suggestions/{suggestion_id}/decline", response_model=schemas.Message)
def decline_reward_suggestion(suggestion_id: int, current_user: models.User = Depends(Parent), db: Session = Depends(deps.get_db)):
    db.delete(owned_reward_suggestion(db, suggestion_id, current_user))
    db.commit()
    return {"message": "Reward idea declined."}


# ---------------------------------------------------------------- allowance: gold coins per week or month


def owned_child(db: Session, child_id: int, parent: models.User) -> models.User:
    child = crud.get_user(db, child_id)
    if not child or child.role != models.UserRole.child or child.family_id != parent.family_id:
        raise not_found("Kid not found")
    return child


@app.get("/api/child/allowance", response_model=schemas.AllowanceRead)
def my_allowance(current_user: models.User = Depends(Child), db: Session = Depends(deps.get_db)):
    return crud.allowance_view(db, current_user)


@app.get("/api/parent/children/{child_id}/allowance", response_model=schemas.AllowanceRead)
def kid_allowance(child_id: int, current_user: models.User = Depends(Parent), db: Session = Depends(deps.get_db)):
    return crud.allowance_view(db, owned_child(db, child_id, current_user))


@app.put("/api/parent/children/{child_id}/allowance", response_model=schemas.AllowanceRead)
def set_allowance(child_id: int, body: schemas.AllowanceTargetUpdate, background: BackgroundTasks, current_user: models.User = Depends(Parent), db: Session = Depends(deps.get_db)):
    child = owned_child(db, child_id, current_user)
    child.allowance_target = body.target
    child.allowance_period = body.period
    if "amount" in body.model_fields_set:
        child.allowance_amount = None if body.amount is None else crud.to_minor(body.amount)
    if body.currency is not None:
        child.currency = body.currency
    db.commit()
    notify_allowance(background, db, child)
    return crud.allowance_view(db, child)


@app.put("/api/parent/children/{child_id}/currency", response_model=schemas.CurrencyUpdate)
def set_currency(child_id: int, body: schemas.CurrencyUpdate, current_user: models.User = Depends(Parent), db: Session = Depends(deps.get_db)):
    child = owned_child(db, child_id, current_user)
    child.currency = body.currency
    db.commit()
    return {"currency": child.currency}


@app.post("/api/parent/children/{child_id}/coin-changes", response_model=schemas.CoinChangeRead)
def add_coin_change(child_id: int, body: schemas.CoinChangeCreate, background: BackgroundTasks, current_user: models.User = Depends(Parent), db: Session = Depends(deps.get_db)):
    child = owned_child(db, child_id, current_user)
    change = models.CoinChange(child_id=child.id, parent_id=current_user.id, kind=body.kind, amount=body.amount, reason=body.reason)
    db.add(change)
    db.commit()
    db.refresh(change)
    sign = "+" if body.kind == "good" else "−"
    label = "Good" if body.kind == "good" else "Bad"
    crud.notify(db, [child.id], "coin_change", f"{label}: {sign}{body.amount} gold coins 🪙", body.reason, sender_id=current_user.id)
    background.add_task(push.notify, child.id, "Gold coins updated 🪙", f"{sign}{body.amount} coins: {body.reason}", "/child")
    notify_allowance(background, db, child)
    return change


@app.delete("/api/parent/coin-changes/{change_id}", response_model=schemas.Message)
def delete_coin_change(change_id: int, background: BackgroundTasks, current_user: models.User = Depends(Parent), db: Session = Depends(deps.get_db)):
    change = db.get(models.CoinChange, change_id)
    if not change or change.child.family_id != current_user.family_id:
        raise not_found("Coin change not found")
    child = change.child
    db.delete(change)
    db.commit()
    notify_allowance(background, db, child)
    return {"message": "Coin change removed."}


# ---------------------------------------------------------------- money: cash flow


def decide_transaction(db: Session, transaction: models.MoneyTransaction, parent: models.User, approve: bool) -> models.MoneyTransaction:
    """A parent confirms or declines a kid's request, and the kid is told."""
    transaction = crud.decide_transaction(db, transaction, parent, approve)
    child = transaction.child
    what = f"{crud.money_text(transaction.amount)} {child.currency} for {transaction.reason}"
    if approve:
        crud.notify(db, [child.id], "money_decision", "Money request approved ✅", f"{crud.display_name(parent)} approved your request: {what}", sender_id=parent.id, transaction_id=transaction.id)
    else:
        crud.notify(db, [child.id], "money_decision", "Money request declined", f"{crud.display_name(parent)} declined your request: {what}", sender_id=parent.id, transaction_id=transaction.id)
    return transaction


@app.get("/api/child/money", response_model=schemas.MoneyView)
def my_money(limit: int = Query(crud.LIST_LIMIT, ge=1, le=crud.MAX_LIST_LIMIT), current_user: models.User = Depends(Child), db: Session = Depends(deps.get_db)):
    return crud.money_view(db, current_user, limit)


@app.get("/api/parent/children/{child_id}/money", response_model=schemas.MoneyView)
def kid_money(child_id: int, limit: int = Query(crud.LIST_LIMIT, ge=1, le=crud.MAX_LIST_LIMIT), current_user: models.User = Depends(Parent), db: Session = Depends(deps.get_db)):
    return crud.money_view(db, owned_child(db, child_id, current_user), limit)


@app.post("/api/parent/children/{child_id}/money/transactions", response_model=schemas.MoneyTransactionRead)
def add_money_transaction(child_id: int, body: schemas.MoneyTransactionCreate, current_user: models.User = Depends(Parent), db: Session = Depends(deps.get_db)):
    """A parent adds (positive) or takes (negative) money. It counts at once, with no approval."""
    child = owned_child(db, child_id, current_user)
    transaction = crud.add_transaction(db, child, crud.to_minor(body.amount), body.reason, current_user, "confirmed")
    verb, title = ("added", "Money added 💰") if body.amount > 0 else ("took", "Money taken 💸")
    message = f"{crud.display_name(current_user)} {verb} {crud.money_text(transaction.amount)} {child.currency}: {body.reason}"
    crud.notify(db, [child.id], "money_decision", title, message, sender_id=current_user.id, transaction_id=transaction.id)
    return crud.transaction_view(transaction)


@app.post("/api/child/money/transactions", response_model=schemas.MoneyTransactionRead)
def ask_for_money(body: schemas.MoneyRequestCreate, current_user: models.User = Depends(Child), db: Session = Depends(deps.get_db)):
    """A kid says the parents owe them (claim) or that they owe the parents (debt). It waits for a parent."""
    if crud.pending_money_requests(db, current_user.id) >= MAX_WAITING_MONEY_REQUESTS:
        raise HTTPException(status_code=400, detail=f"You already have {MAX_WAITING_MONEY_REQUESTS} waiting requests.")
    claim = body.direction == "claim"
    minor = crud.to_minor(body.amount)
    transaction = crud.add_transaction(db, current_user, minor if claim else -minor, body.reason, current_user, "pending")
    who = "you owe them" if claim else "they owe you"
    parents = crud.family_parents(db, current_user.family_id)
    message = f"{crud.display_name(current_user)} says {who} {crud.money_text(minor)} {current_user.currency}: {body.reason}"
    crud.notify(db, [p.id for p in parents], "money_request", "Money request 💰", message, sender_id=current_user.id, transaction_id=transaction.id)
    return crud.transaction_view(transaction)


@app.post("/api/parent/money/transactions/{transaction_id}/decide", response_model=schemas.MoneyTransactionRead)
def decide_money_transaction(transaction_id: int, body: schemas.MoneyDecision, current_user: models.User = Depends(Parent), db: Session = Depends(deps.get_db)):
    transaction = crud.get_transaction(db, transaction_id)
    if not transaction or transaction.child.family_id != current_user.family_id:
        raise not_found("Transaction not found")
    if transaction.status != "pending":
        raise HTTPException(status_code=409, detail="Already handled.")
    return crud.transaction_view(decide_transaction(db, transaction, current_user, body.approve))


# ---------------------------------------------------------------- money: investments (parents manage, kids view)


def owned_investment(db: Session, investment_id: int, parent: models.User) -> models.Investment:
    investment = crud.get_investment(db, investment_id)
    if not investment or crud.get_user(db, investment.child_id).family_id != parent.family_id:
        raise not_found("Investment not found")
    return investment


@app.get("/api/child/investments", response_model=schemas.InvestmentsView)
def my_investments(current_user: models.User = Depends(Child), db: Session = Depends(deps.get_db)):
    return crud.investments_view(db, current_user)


@app.get("/api/parent/children/{child_id}/investments", response_model=schemas.InvestmentsView)
def kid_investments(child_id: int, current_user: models.User = Depends(Parent), db: Session = Depends(deps.get_db)):
    return crud.investments_view(db, owned_child(db, child_id, current_user))


@app.post("/api/parent/children/{child_id}/investments", response_model=schemas.InvestmentRead)
def add_investment(child_id: int, body: schemas.InvestmentIn, current_user: models.User = Depends(Parent), db: Session = Depends(deps.get_db)):
    child = owned_child(db, child_id, current_user)
    return crud.investment_view(crud.save_investment(db, models.Investment(child_id=child.id), body), crud.today())


@app.put("/api/parent/investments/{investment_id}", response_model=schemas.InvestmentRead)
def update_investment(investment_id: int, body: schemas.InvestmentIn, current_user: models.User = Depends(Parent), db: Session = Depends(deps.get_db)):
    """Replaces the investment's details: send every field."""
    return crud.investment_view(crud.save_investment(db, owned_investment(db, investment_id, current_user), body), crud.today())


@app.delete("/api/parent/investments/{investment_id}", response_model=schemas.Message)
def delete_investment(investment_id: int, current_user: models.User = Depends(Parent), db: Session = Depends(deps.get_db)):
    crud.delete_investment(db, owned_investment(db, investment_id, current_user))
    return {"message": "Investment removed."}


# ---------------------------------------------------------------- inbox


def owned_notification(db: Session, notification_id: int, user: models.User) -> models.Notification:
    """A notification in the user's own inbox that has not been dismissed."""
    notification = db.get(models.Notification, notification_id)
    if not notification or notification.recipient_id != user.id or notification.status == "dismissed":
        raise not_found("Notification not found")
    return notification


@app.get("/api/me/notifications", response_model=list[schemas.NotificationRead])
def list_notifications(archived: bool = False, limit: int = Query(crud.LIST_LIMIT, ge=1, le=crud.MAX_LIST_LIMIT), current_user: models.User = Depends(deps.get_current_user), db: Session = Depends(deps.get_db)):
    return crud.list_notifications(db, current_user.id, archived, limit)


@app.post("/api/me/notifications/{notification_id}/dismiss", response_model=schemas.Message)
def dismiss_notification(notification_id: int, current_user: models.User = Depends(deps.get_current_user), db: Session = Depends(deps.get_db)):
    crud.set_notification_status(db, owned_notification(db, notification_id, current_user), "dismissed")
    return {"message": "Notification dismissed"}


@app.post("/api/me/notifications/{notification_id}/archive", response_model=schemas.NotificationRead)
def archive_notification(notification_id: int, current_user: models.User = Depends(deps.get_current_user), db: Session = Depends(deps.get_db)):
    return crud.set_notification_status(db, owned_notification(db, notification_id, current_user), "archived")


@app.post("/api/me/notifications/{notification_id}/restore", response_model=schemas.NotificationRead)
def restore_notification(notification_id: int, current_user: models.User = Depends(deps.get_current_user), db: Session = Depends(deps.get_db)):
    return crud.set_notification_status(db, owned_notification(db, notification_id, current_user), "active")


@app.post("/api/me/notifications/{notification_id}/reply", response_model=schemas.Message)
def reply_to_notification(notification_id: int, body: schemas.ReplyIn, current_user: models.User = Depends(deps.get_current_user), db: Session = Depends(deps.get_db)):
    notification = owned_notification(db, notification_id, current_user)
    if not notification.can_reply:
        raise HTTPException(status_code=400, detail="There is nobody to reply to")
    if auth.reply_limiter.is_blocked(str(current_user.id)):
        raise HTTPException(status_code=429, detail="You are sending a lot of replies. Try again in a while.", headers={"Retry-After": str(auth.reply_limiter.retry_after(str(current_user.id)))})
    auth.reply_limiter.hit(str(current_user.id))
    quote = f"{notification.title}: {notification.body}" if notification.title else notification.body
    crud.notify(db, [notification.sender_id], "reply", "Reply 💬", body.message, sender_id=current_user.id, quote=quote)
    return {"message": "Reply sent"}


@app.post("/api/me/notifications/{notification_id}/action", response_model=schemas.Message)
def act_on_notification(notification_id: int, body: schemas.NotificationAction, background: BackgroundTasks, current_user: models.User = Depends(Parent), db: Session = Depends(deps.get_db)):
    """Decide a request straight from the inbox: the same thing the matching parent endpoint does, then archive the note."""
    notification = owned_notification(db, notification_id, current_user)
    if body.action not in crud.NOTIFICATION_ACTIONS.get(notification.kind, []):
        raise HTTPException(status_code=400, detail="That action does not fit this notification")
    pending = crud.pending_request(db, notification)
    if pending is None:
        crud.set_notification_status(db, notification, "archived")
        raise HTTPException(status_code=409, detail="Already handled.")
    approve = body.action == "approve"
    if isinstance(pending, models.Redemption):
        fulfill_and_tell(db, pending, current_user)
    elif isinstance(pending, models.MoneyTransaction):
        decide_transaction(db, pending, current_user, approve)
    elif isinstance(pending, models.TaskOccurrence) and approve:
        approve_occurrence_of_child(background, db, pending, current_user)
    elif isinstance(pending, models.TaskOccurrence):
        reject_occurrence_of_child(db, pending, current_user)
    elif approve:
        approve_assignment(background, db, pending, current_user)
    else:
        reject_assignment(db, pending, current_user)
    crud.set_notification_status(db, notification, "archived")
    return {"message": {"approve": "Approved.", "decline": "Declined.", "fulfill": "Reward marked as given."}[body.action]}


@app.get("/api/me/notification-settings", response_model=schemas.NotificationSettings)
def get_notification_settings(current_user: models.User = Depends(deps.get_current_user)):
    return {"email": crud.email_settings(current_user)}


@app.put("/api/me/notification-settings", response_model=schemas.NotificationSettings)
def update_notification_settings(body: schemas.NotificationSettings, current_user: models.User = Depends(deps.get_current_user), db: Session = Depends(deps.get_db)):
    crud.save_email_settings(db, current_user, body.email.model_dump())
    return {"email": crud.email_settings(current_user)}


# ---------------------------------------------------------------- announcements


def announcement_recipients(db: Session, parent: models.User, body: schemas.AnnouncementCreate) -> list[models.User]:
    members = crud.family_members(db, parent.family_id)
    if body.audience == "all_kids":
        return [m for m in members if m.role == models.UserRole.child]
    if body.audience == "all_parents":
        return [m for m in members if m.role == models.UserRole.parent]
    by_id = {m.id: m for m in members}
    if any(recipient_id not in by_id for recipient_id in body.recipient_ids):
        raise HTTPException(status_code=400, detail="Recipients must be members of your family")
    return [by_id[recipient_id] for recipient_id in dict.fromkeys(body.recipient_ids)]


@app.post("/api/parent/announcements", response_model=schemas.AnnouncementRead)
def create_announcement(body: schemas.AnnouncementCreate, background: BackgroundTasks, current_user: models.User = Depends(Parent), db: Session = Depends(deps.get_db)):
    recipients = announcement_recipients(db, current_user, body)
    announcement = models.Announcement(
        family_id=current_user.family_id,
        title=body.title,
        message=body.message,
        audience=body.audience,
        recipient_count=len(recipients),
    )
    db.add(announcement)
    db.commit()
    db.refresh(announcement)
    crud.notify(db, [r.id for r in recipients], "announcement", body.title, body.message, sender_id=current_user.id)
    sender = crud.display_name(current_user)
    for recipient in recipients:
        if recipient.role == models.UserRole.parent and recipient.email_announcements and can_mail(recipient):
            background.add_task(mailer.send_announcement, recipient.email, recipient.full_name, sender, body.title, body.message)
    return announcement


@app.get("/api/parent/announcements", response_model=list[schemas.AnnouncementRead])
def list_announcements(current_user: models.User = Depends(Parent), db: Session = Depends(deps.get_db)):
    return crud.list_announcements(db, current_user.family_id)
