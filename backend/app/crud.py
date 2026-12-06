import calendar
import secrets
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Iterable, List, Optional

from sqlalchemy import func
from sqlalchemy.orm import Session, selectinload

from . import auth, models, schemas
from .timeutil import as_utc, utcnow

PRIORITY_STARS = {"Low": 1, "Medium": 2, "High": 3}
MAX_OCCURRENCES = 100
# Lists a kid can grow (notifications, money lines, ideas, redemptions) return at most this many of the newest rows unless asked for fewer.
LIST_LIMIT = 200
MAX_LIST_LIMIT = 500
# Each badge is (key, title, emoji, rule over the child's stats). Every badge is always returned.
BADGES = [
    ("first_task", "First mission", "🎯", lambda s: s["completed_count"] >= 1),
    ("streak_3", "On a roll", "🔥", lambda s: s["streak_days"] >= 3),
    ("streak_7", "Week warrior", "🏅", lambda s: s["streak_days"] >= 7),
    ("stars_10", "Star collector", "⭐", lambda s: s["stars"] >= 10),
    ("stars_50", "Star champion", "🌟", lambda s: s["stars"] >= 50),
    ("tasks_25", "Busy bee", "🐝", lambda s: s["completed_count"] >= 25),
]


# ---------------------------------------------------------------- users


REWARD_BANK = (
    ("Pizza night", "🍕", 5),
    ("Movie night", "🎬", 3),
    ("Extra screen hour", "📺", 2),
    ("Ice cream", "🍦", 2),
    ("Bakery morning", "🥐", 4),
    ("Park trip", "🌳", 4),
    ("Game time", "🎮", 3),
    ("Baking together", "🧁", 3),
    ("Sleep-in", "😴", 4),
)

TASK_BANK = (
    "Take out the garbage",
    "Unload the dishwasher",
    "Do homework",
    "Clean room",
    "Clean toilets",
    "Vacuum",
    "Water plants",
)


def display_name(user: models.User) -> str:
    return user.full_name or user.username or user.email


def get_user_by_email(db: Session, email: str) -> Optional[models.User]:
    return db.query(models.User).filter(func.lower(models.User.email) == email.lower()).first()


def get_user_by_username(db: Session, username: str) -> Optional[models.User]:
    return db.query(models.User).filter(func.lower(models.User.username) == username.lower()).first()


def get_user_by_identifier(db: Session, identifier: str) -> Optional[models.User]:
    """Sign-in name: an exact email address wins over a username that happens to look the same."""
    return get_user_by_email(db, identifier) or get_user_by_username(db, identifier)


def get_user(db: Session, user_id: int) -> Optional[models.User]:
    return db.get(models.User, user_id)


def get_users(db: Session) -> List[models.User]:
    return db.query(models.User).order_by(models.User.created_at.desc(), models.User.id.desc()).all()


def get_children(db: Session, family_id: int) -> List[models.User]:
    return (
        db.query(models.User)
        .filter(models.User.role == models.UserRole.child, models.User.family_id == family_id)
        .order_by(models.User.created_at.desc(), models.User.id.desc())
        .all()
    )


def find_identity_conflict(db: Session, email: Optional[str], username: Optional[str], exclude_id: Optional[int] = None) -> bool:
    """True when the email or username is already taken, as an email or as a username (so neither can mimic the other)."""
    for value in (email, username):
        for user in (value and get_user_by_email(db, value), value and get_user_by_username(db, value)):
            if user and user.id != exclude_id:
                return True
    return False


def add_user(
    db: Session,
    *,
    email: Optional[str],
    username: Optional[str],
    full_name: Optional[str],
    password: str,
    role: models.UserRole,
    family_id: Optional[int] = None,
    avatar: Optional[str] = None,
    color: Optional[str] = None,
    email_verified: bool = True,
) -> models.User:
    user = models.User(
        email=email,
        username=username,
        full_name=full_name,
        hashed_password=auth.get_password_hash(password),
        role=role,
        token_version=0,
        family_id=family_id,
        avatar=avatar,
        color=color,
        email_verified=email_verified,
        unverified_since=None if email_verified else utcnow(),
    )
    db.add(user)
    db.commit()
    ensure_owner(db, family_id)
    db.refresh(user)
    return user


def update_user(db: Session, user: models.User, user_update: schemas.UserUpdate) -> models.User:
    for field, value in user_update.model_dump(exclude_unset=True).items():
        setattr(user, field, value)
    db.commit()
    ensure_owner(db, user.family_id)
    db.refresh(user)
    return user


def update_profile(db: Session, user: models.User, profile: schemas.ProfileUpdate) -> models.User:
    for field, value in profile.model_dump(exclude_unset=True).items():
        if value is None and field in ("email", "username"):  # a blank email or username keeps the current one
            continue
        setattr(user, field, value)
    db.commit()
    db.refresh(user)
    return user


def set_password(db: Session, user: models.User, new_password: str) -> None:
    user.hashed_password = auth.get_password_hash(new_password)
    user.token_version = (user.token_version or 0) + 1
    db.commit()


def family_parents(db: Session, family_id: int) -> List[models.User]:
    return db.query(models.User).filter(models.User.family_id == family_id, models.User.role == models.UserRole.parent).all()


def mark_unverified(user: models.User) -> None:
    """The caller commits."""
    user.email_verified, user.unverified_since = False, utcnow()


def mark_verified(user: models.User) -> None:
    """The caller commits."""
    user.email_verified, user.unverified_since = True, None


def has_history(db: Session, user: models.User) -> bool:
    """True when the account made or earned anything: missions, star history or money lines."""
    made = db.query(models.Task).filter(models.Task.created_by == user.id).count()
    earned = db.query(models.CompletionEvent).filter(models.CompletionEvent.child_id == user.id).count()
    money = db.query(models.MoneyTransaction).filter(
        (models.MoneyTransaction.child_id == user.id) | (models.MoneyTransaction.created_by_id == user.id) | (models.MoneyTransaction.decided_by_id == user.id)
    ).count()
    return bool(made or earned or money)


def prune_unverified_users(db: Session, now: datetime) -> None:
    """Remove parent sign-ups that stayed unconfirmed for a week and never did anything.
    The week counts from when the account became unverified (a confirmed parent who changes their email starts over),
    and an account with missions, stars or money is never removed."""
    cutoff = now - timedelta(days=7)
    unverified = db.query(models.User).filter(
        models.User.email_verified.is_(False), models.User.role == models.UserRole.parent, models.User.unverified_since.isnot(None)
    ).all()
    for user in unverified:
        if as_utc(user.unverified_since) < cutoff and not has_history(db, user):
            delete_user(db, user)


def ensure_owner(db: Session, family_id: Optional[int]) -> None:
    """A family's owner is one of its parents. When there is none (the owner left or was removed), the parent
    who has been in the family the longest takes over."""
    family = family_id and get_family(db, family_id)
    if not family:
        return
    parents = db.query(models.User).filter(models.User.family_id == family.id, models.User.role == models.UserRole.parent).order_by(models.User.created_at, models.User.id).all()
    if family.owner_id not in [p.id for p in parents]:
        family.owner_id = parents[0].id if parents else None
        db.commit()


def is_family_owner(user: models.User) -> bool:
    return user.role == models.UserRole.parent and user.family is not None and user.family.owner_id == user.id


def regenerate_invite_code(db: Session, family: models.Family) -> models.Family:
    family.invite_code = new_invite_code()
    db.commit()
    return family


def delete_user(db: Session, user: models.User) -> None:
    family_id = user.family_id
    if user.role == models.UserRole.parent and family_id:
        # The family's missions outlive the parent who made them: another parent takes them over.
        successor = (
            db.query(models.User)
            .filter(models.User.family_id == family_id, models.User.role == models.UserRole.parent, models.User.id != user.id)
            .order_by(models.User.created_at, models.User.id)
            .first()
        )
        if successor:
            db.query(models.Task).filter(models.Task.created_by == user.id).update({"created_by": successor.id})
            db.expire(user, ["tasks_created"])
    # Tasks they created (when no other parent could take them), their assignments, star history and redemptions cascade through the ORM.
    # A coin change a removed parent made stays on the kid's record, just without a name.
    db.query(models.CoinChange).filter(models.CoinChange.parent_id == user.id).update({"parent_id": None})
    db.query(models.TaskOccurrence).filter(models.TaskOccurrence.completed_by == user.id).update({"completed_by": None})
    # Cash flow lines a removed parent made or decided stay on the kid's log, just without a name.
    db.query(models.MoneyTransaction).filter(models.MoneyTransaction.created_by_id == user.id).update({"created_by_id": None})
    db.query(models.MoneyTransaction).filter(models.MoneyTransaction.decided_by_id == user.id).update({"decided_by_id": None})
    # Their inbox goes with them; notes they sent stay in other inboxes without a name. History keeps the line, without the name.
    db.query(models.Notification).filter(models.Notification.recipient_id == user.id).delete()
    db.query(models.Notification).filter(models.Notification.sender_id == user.id).update({"sender_id": None})
    db.query(models.TaskEvent).filter(models.TaskEvent.child_id == user.id).update({"child_id": None})
    # Turn-taking tasks the child was part of must still have someone holding the turn.
    turn_tasks = [a.task for a in user.assignments if a.task.task_type == models.TaskType.rotating]
    db.delete(user)
    db.commit()
    ensure_owner(db, family_id)
    ensure_turns(db, turn_tasks)


def check_password(db: Session, user: Optional[models.User], password: str) -> bool:
    """True when `password` is the user's. With no user the work is done against a dummy hash, so the answer takes
    as long either way. A hash made with fewer rounds than today's is replaced after a successful check."""
    matches, stronger = auth.verify_and_upgrade(password, user.hashed_password if user else auth.DUMMY_HASH)
    if user and matches and stronger:
        user.hashed_password = stronger
        db.commit()
    return bool(user) and matches


def get_or_create_app_secret(db: Session, name: str) -> str:
    secret = db.get(models.AppSecret, name)
    if secret is None:
        secret = models.AppSecret(name=name, value=secrets.token_urlsafe(48))
        db.add(secret)
        db.commit()
    return secret.value


def get_app_secret(db: Session, name: str) -> Optional[str]:
    secret = db.get(models.AppSecret, name)
    return secret.value if secret else None


def set_app_secret(db: Session, name: str, value: str) -> None:
    secret = db.get(models.AppSecret, name)
    if secret is None:
        db.add(models.AppSecret(name=name, value=value))
    else:
        secret.value = value
    db.commit()


# ---------------------------------------------------------------- families


def new_invite_code() -> str:
    return secrets.token_urlsafe(6)


def create_family(db: Session, name: str) -> models.Family:
    family = models.Family(name=name, invite_code=new_invite_code())
    db.add(family)
    db.commit()
    db.refresh(family)
    return family


def get_family(db: Session, family_id: int) -> Optional[models.Family]:
    return db.get(models.Family, family_id)


def get_family_by_code(db: Session, invite_code: str) -> Optional[models.Family]:
    return db.query(models.Family).filter(models.Family.invite_code == invite_code.strip()).first()


def family_members(db: Session, family_id: int) -> List[models.User]:
    return db.query(models.User).filter(models.User.family_id == family_id).order_by(models.User.created_at, models.User.id).all()


def family_summaries(db: Session) -> List[dict]:
    families = db.query(models.Family).order_by(models.Family.id).all()
    return [{"id": f.id, "name": f.name, "member_count": len(f.members)} for f in families]


def assign_orphan_families(db: Session) -> None:
    """Give parents and kids created before families existed a family of their own."""
    orphans = db.query(models.User).filter(models.User.family_id.is_(None), models.User.role != models.UserRole.admin).all()
    for user in orphans:
        family = models.Family(name=f"{display_name(user)}'s family", invite_code=new_invite_code(), owner_id=user.id if user.role == models.UserRole.parent else None)
        db.add(family)
        db.flush()
        user.family_id = family.id
    if orphans:
        db.commit()


def reset_family(db: Session, family: models.Family) -> None:
    """Clear what the family has built up. Its people (accounts, emails, avatars, passwords), its name and its photo stay."""
    member_ids = [member.id for member in family.members]
    for task in db.query(models.Task).join(models.User, models.Task.created_by == models.User.id).filter(models.User.family_id == family.id).all():
        db.delete(task)  # assignments, occurrences and history go with it
    db.query(models.Notification).filter(models.Notification.recipient_id.in_(member_ids)).delete()
    db.query(models.CompletionEvent).filter(models.CompletionEvent.child_id.in_(member_ids)).delete()
    db.query(models.CoinChange).filter(models.CoinChange.child_id.in_(member_ids)).delete()
    db.query(models.Redemption).filter(models.Redemption.child_id.in_(member_ids)).delete()
    db.query(models.Reward).filter(models.Reward.family_id == family.id).delete()
    db.query(models.TaskSuggestion).filter(models.TaskSuggestion.family_id == family.id).delete()
    db.query(models.RewardSuggestion).filter(models.RewardSuggestion.family_id == family.id).delete()
    db.query(models.Announcement).filter(models.Announcement.family_id == family.id).delete()
    # The cash flow log and the investments are permanent: no endpoint edits or deletes them.
    # This reset (and removing the kid's account) is the only way they are ever removed. The kids' currency stays.
    db.query(models.MoneyTransaction).filter(models.MoneyTransaction.child_id.in_(member_ids)).delete()
    db.query(models.Investment).filter(models.Investment.child_id.in_(member_ids)).delete()
    db.commit()


# ---------------------------------------------------------------- tasks


def all_children(db: Session, child_ids: Iterable[int], family_id: int) -> bool:
    ids = set(child_ids)
    found = (
        db.query(models.User)
        .filter(models.User.id.in_(ids), models.User.role == models.UserRole.child, models.User.family_id == family_id)
        .count()
    )
    return found == len(ids)


def task_shape_error(task_type: str, recurrence: Optional[str], assignee_ids: List[int]) -> Optional[str]:
    if task_type == models.TaskType.rotating and len(set(assignee_ids)) < 2:
        return "Rotating tasks require at least 2 assignees"
    if task_type == models.TaskType.recurring and not recurrence:
        return "Recurring tasks require a recurrence"
    return None


def _record(
    db: Session,
    task: models.Task,
    kind: str,
    child_id: Optional[int] = None,
    occurrence: Optional[models.TaskOccurrence] = None,
    note: Optional[str] = None,
) -> None:
    """Add a line to the mission's history. The caller commits."""
    day = as_utc(occurrence.occurrence_date).date() if occurrence else None
    db.add(models.TaskEvent(task_id=task.id, kind=kind, child_id=child_id, occurrence_date=day, note=note))


def create_task(db: Session, data: schemas.TaskCreate, creator_id: int) -> models.Task:
    recurring = data.task_type == models.TaskType.recurring
    task = models.Task(
        title=data.title,
        description=data.description,
        due_date=data.due_date,
        # Default recurring tasks to the start of today so each period's chore is available all day.
        start_date=data.start_date or (utcnow().replace(hour=0, minute=0, second=0, microsecond=0) if recurring else None),
        priority=data.priority,
        stars=data.stars or PRIORITY_STARS.get(data.priority, 1),
        recurrence=data.recurrence if recurring else None,
        task_type=data.task_type,
        requires_approval=data.requires_approval,
        status=models.TaskStatus.pending,
        created_by=creator_id,
    )
    db.add(task)
    db.flush()
    assign_task(task, data.assignee_ids)
    _record(db, task, "created")
    sync_occurrences(task)
    db.commit()
    db.refresh(task)
    return task


def assign_task(task: models.Task, child_ids: List[int]) -> List[int]:
    """Set the task's assignees, keeping progress for children who stay. Returns newly added child ids."""
    child_ids = list(dict.fromkeys(child_ids))
    rotating = task.task_type == models.TaskType.rotating
    existing = {a.child_id: a for a in task.assignments}
    for child_id, assignment in existing.items():
        if child_id not in child_ids:
            task.assignments.remove(assignment)
    added = []
    for order, child_id in enumerate(child_ids):
        assignment = existing.get(child_id)
        if assignment is None:
            assignment = models.TaskAssignment(child_id=child_id, completed=False, is_active=False)
            task.assignments.append(assignment)
            added.append(child_id)
        assignment.rotation_order = order if rotating else None
    ordered = sorted(task.assignments, key=lambda a: child_ids.index(a.child_id))
    if rotating:
        current = next((a for a in ordered if a.is_active), None)
        active = current or ordered[0]
        for assignment in ordered:
            assignment.is_active = assignment is active
        if current is None:  # the child holding the turn was removed, so the first child takes it
            active.completed, active.completed_at = False, None
    else:
        for assignment in ordered:
            assignment.is_active = True
    return added


def _schedule(start: datetime, recurrence: str, step: int) -> datetime:
    if recurrence == "daily":
        return start + timedelta(days=step)
    if recurrence == "weekly":
        return start + timedelta(weeks=step)
    months = step if recurrence == "monthly" else 12 * step
    index = start.month - 1 + months
    year, month = start.year + index // 12, index % 12 + 1
    # Clamp to the month length so the 31st (or Feb 29th) keeps working.
    return start.replace(year=year, month=month, day=min(start.day, calendar.monthrange(year, month)[1]))


def _last_step(start: datetime, recurrence: str, until: datetime) -> int:
    """The highest step whose date is not after `until` (-1 when even the first date is after it), counted without walking the steps."""
    if until < start:
        return -1
    if recurrence in ("daily", "weekly"):
        return (until - start) // timedelta(days=1 if recurrence == "daily" else 7)
    months = (until.year - start.year) * 12 + until.month - start.month
    step = months if recurrence == "monthly" else months // 12
    # The date for that step can fall later in the month (or the year) than `until`: then it is one step too far.
    return step if _schedule(start, recurrence, step) <= until else step - 1


def recurrence_dates(start: datetime, recurrence: str, until: datetime) -> List[datetime]:
    """The newest MAX_OCCURRENCES scheduled dates up to `until`, oldest first."""
    last = _last_step(start, recurrence, until)
    return [_schedule(start, recurrence, step) for step in range(max(0, last - MAX_OCCURRENCES + 1), last + 1)]


def sync_occurrences(task: models.Task) -> bool:
    """Make sure a recurring task has one occurrence per scheduled date up to now. Returns True if changed."""
    wanted = set()
    if task.task_type == models.TaskType.recurring and task.recurrence:
        start = as_utc(task.start_date or task.created_at)
        wanted = set(recurrence_dates(start, task.recurrence, utcnow()))
    changed = False
    for occurrence in list(task.occurrences):
        when = as_utc(occurrence.occurrence_date)
        if when in wanted:
            wanted.discard(when)
        elif occurrence.status != models.TaskStatus.completed:
            task.occurrences.remove(occurrence)
            changed = True
    for when in sorted(wanted):
        task.occurrences.append(models.TaskOccurrence(occurrence_date=when, status=models.TaskStatus.pending))
        changed = True
    return changed


def refresh_tasks(db: Session, tasks: List[models.Task]) -> List[models.Task]:
    if any([sync_occurrences(task) for task in tasks]):
        db.commit()
    return tasks


def _task_query(db: Session):
    return db.query(models.Task).options(selectinload(models.Task.assignments), selectinload(models.Task.occurrences))


def get_task(db: Session, task_id: int) -> Optional[models.Task]:
    return db.get(models.Task, task_id)


def get_tasks_for_family(db: Session, family_id: int, status: Optional[str] = None, child_id: Optional[int] = None) -> List[models.Task]:
    """Tasks created by any parent in the family."""
    query = _task_query(db).join(models.User, models.Task.created_by == models.User.id).filter(models.User.family_id == family_id)
    if status in models.TaskStatus.__members__:
        query = query.filter(models.Task.status == models.TaskStatus(status))
    if child_id:
        query = query.join(models.Task.assignments).filter(models.TaskAssignment.child_id == child_id)
    return query.order_by(models.Task.created_at.desc(), models.Task.id.desc()).all()


def get_tasks_for_child(db: Session, child_id: int) -> List[models.Task]:
    return (
        _task_query(db)
        .join(models.Task.assignments)
        .filter(models.TaskAssignment.child_id == child_id)
        .filter((models.Task.task_type != models.TaskType.rotating) | (models.TaskAssignment.is_active == True))  # noqa: E712
        .order_by(models.Task.created_at.desc(), models.Task.id.desc())
        .all()
    )


def update_task(db: Session, task: models.Task, task_update: schemas.TaskUpdate) -> List[int]:
    """Apply an update and return child ids that were newly assigned."""
    changes = task_update.model_dump(exclude_unset=True)
    assignee_ids = changes.pop("assignee_ids", None)
    for field, value in changes.items():
        setattr(task, field, value)
    if task.task_type != models.TaskType.recurring:
        task.recurrence = None
    added = assign_task(task, assignee_ids if assignee_ids is not None else [a.child_id for a in task.assignments])
    _record(db, task, "edited")
    sync_occurrences(task)
    db.commit()
    db.refresh(task)
    return added


def delete_task(db: Session, task: models.Task) -> None:
    db.delete(task)
    db.commit()


def _rotation(task: models.Task) -> List[models.TaskAssignment]:
    return sorted(task.assignments, key=lambda a: a.rotation_order or 0)


def _next_in_rotation(ordered: List[models.TaskAssignment], current: Optional[models.TaskAssignment]) -> models.TaskAssignment:
    """The child after `current`, wrapping around to the first child. Without a current child, the first one."""
    if current is None:
        return ordered[0]
    return ordered[(ordered.index(current) + 1) % len(ordered)]


def _hand_turn(db: Session, task: models.Task, current: Optional[models.TaskAssignment]) -> models.TaskAssignment:
    """Make the child after `current` the only active one. A turn-taking task never finishes; it cycles."""
    following = _next_in_rotation(_rotation(task), current)
    for assignment in task.assignments:
        assignment.is_active = assignment is following
    if current is not None:  # the turn ends here, whether the child finished it or the parent moved it on
        current.completed, current.completed_at = True, current.completed_at or utcnow()
    following.completed, following.completed_at = False, None
    task.status = models.TaskStatus.pending
    _record(db, task, "turn_passed", child_id=current.child_id if current else None, note=f"{display_name(following.child)}'s turn now")
    return following


def ensure_turns(db: Session, tasks: List[models.Task]) -> None:
    """A turn-taking task always has one active child. If the child holding the turn is gone, the first child takes it."""
    for task in tasks:
        if task.assignments and not any(a.is_active for a in task.assignments):
            _hand_turn(db, task, None)
    db.commit()


def advance_rotating_task(db: Session, task: models.Task) -> int:
    """Parent passes a rotating task to the next child in order. Returns the newly active child id."""
    current = next((a for a in task.assignments if a.is_active), None)
    following = _hand_turn(db, task, current)
    db.commit()
    return following.child_id


def _award(db: Session, child_id: int, task: models.Task) -> None:
    db.add(
        models.CompletionEvent(
            child_id=child_id,
            task_id=task.id,
            task_title=task.title,
            stars=task.stars,
            completed_at=utcnow(),
        )
    )


def complete_assignment(db: Session, assignment: models.TaskAssignment, approved: bool = False) -> Optional[int]:
    """Mark a child's assignment done and award stars. A turn-taking task passes on: returns the next child's id."""
    task = assignment.task
    assignment.completed = True
    assignment.completed_at = utcnow()
    assignment.awaiting_approval = False
    _award(db, assignment.child_id, task)
    _record(db, task, "approved" if approved else "completed", child_id=assignment.child_id)
    next_child_id = None
    if task.task_type == models.TaskType.rotating:
        # A child whose turn already passed (approved late) does not move the turn.
        if assignment.is_active:
            next_child_id = _hand_turn(db, task, assignment).child_id
    elif all(a.completed for a in task.assignments):
        task.status = models.TaskStatus.completed
    else:
        task.status = models.TaskStatus.in_progress
    db.commit()
    return next_child_id


def request_assignment_approval(db: Session, assignment: models.TaskAssignment) -> None:
    assignment.awaiting_approval = True
    _record(db, assignment.task, "approval_requested", child_id=assignment.child_id)
    db.commit()


def reject_assignment(db: Session, assignment: models.TaskAssignment) -> None:
    assignment.awaiting_approval = False
    _record(db, assignment.task, "declined", child_id=assignment.child_id)
    db.commit()


def get_task_events(db: Session, task_id: int) -> List[models.TaskEvent]:
    return (
        db.query(models.TaskEvent)
        .filter(models.TaskEvent.task_id == task_id)
        .order_by(models.TaskEvent.at.desc(), models.TaskEvent.id.desc())
        .all()
    )


def update_task_status(db: Session, task: models.Task, new_status: models.TaskStatus) -> None:
    previous = task.status
    if previous != new_status:
        task.status = new_status
        if new_status == models.TaskStatus.completed:
            _record(db, task, "completed")
        elif previous == models.TaskStatus.completed:
            _record(db, task, "reset")
        db.commit()


def get_occurrence(db: Session, occurrence_id: int) -> Optional[models.TaskOccurrence]:
    return db.get(models.TaskOccurrence, occurrence_id)


def _mark_occurrence(occurrence: models.TaskOccurrence, user_id: int, new_status: models.TaskStatus) -> None:
    done = new_status == models.TaskStatus.completed
    occurrence.status = new_status
    occurrence.completed_at = utcnow() if done else None
    occurrence.completed_by = user_id if done else None
    occurrence.awaiting_approval = False


def set_occurrence_status(db: Session, occurrence: models.TaskOccurrence, user_id: int, new_status: models.TaskStatus) -> models.TaskOccurrence:
    """A parent sets an occurrence's status directly, without a child."""
    previous = occurrence.status
    if previous != new_status:
        _mark_occurrence(occurrence, user_id, new_status)
        if new_status == models.TaskStatus.completed:
            _record(db, occurrence.task, "completed", occurrence=occurrence)
        elif previous == models.TaskStatus.completed:
            _record(db, occurrence.task, "reset", occurrence=occurrence)
        db.commit()
    db.refresh(occurrence)
    return occurrence


def complete_occurrence(db: Session, occurrence: models.TaskOccurrence, child_id: int, approved: bool = False) -> bool:
    """A child completes an occurrence (or a parent approves it). Returns False if it was already completed."""
    if occurrence.status == models.TaskStatus.completed:
        return False
    _award(db, child_id, occurrence.task)
    _mark_occurrence(occurrence, child_id, models.TaskStatus.completed)
    _record(db, occurrence.task, "approved" if approved else "completed", child_id=child_id, occurrence=occurrence)
    db.commit()
    return True


def request_occurrence_approval(db: Session, occurrence: models.TaskOccurrence, child_id: int) -> None:
    """Record that a child says they did it. completed_by holds that child until a parent decides."""
    occurrence.awaiting_approval = True
    occurrence.completed_by = child_id
    _record(db, occurrence.task, "approval_requested", child_id=child_id, occurrence=occurrence)
    db.commit()


def reject_occurrence(db: Session, occurrence: models.TaskOccurrence) -> None:
    _record(db, occurrence.task, "declined", child_id=occurrence.completed_by, occurrence=occurrence)
    occurrence.awaiting_approval = False
    occurrence.completed_by = None
    db.commit()


# ---------------------------------------------------------------- rewards


def list_rewards(db: Session, family_id: int, active_only: bool = False) -> List[models.Reward]:
    query = db.query(models.Reward).filter(models.Reward.family_id == family_id)
    if active_only:
        query = query.filter(models.Reward.active == True)  # noqa: E712
    return query.order_by(models.Reward.cost, models.Reward.id).all()


def get_reward(db: Session, reward_id: int) -> Optional[models.Reward]:
    return db.get(models.Reward, reward_id)


def create_reward(db: Session, family_id: int, data: schemas.RewardCreate) -> models.Reward:
    reward = models.Reward(family_id=family_id, name=data.name, emoji=data.emoji, cost=data.cost, active=True)
    db.add(reward)
    db.commit()
    db.refresh(reward)
    return reward


def update_reward(db: Session, reward: models.Reward, data: schemas.RewardUpdate) -> models.Reward:
    for field, value in data.model_dump(exclude_unset=True).items():
        setattr(reward, field, value)
    db.commit()
    db.refresh(reward)
    return reward


def delete_reward(db: Session, reward: models.Reward) -> None:
    db.delete(reward)
    db.commit()


def child_spent(db: Session, child_id: int) -> int:
    return db.query(func.coalesce(func.sum(models.Redemption.cost), 0)).filter(models.Redemption.child_id == child_id).scalar()


def lock_user(db: Session, user_id: int) -> models.User:
    """Take the row lock on a user (PostgreSQL; a no-op on SQLite) until the transaction ends, so that two requests
    from the same child cannot both check the balance before either one spends it."""
    return db.query(models.User).filter(models.User.id == user_id).with_for_update().one()


def redeem(db: Session, child: models.User, reward: models.Reward) -> models.Redemption:
    redemption = models.Redemption(
        reward_id=reward.id,
        reward_name=reward.name,
        reward_emoji=reward.emoji,
        child_id=child.id,
        cost=reward.cost,
        status=models.RedemptionStatus.requested,
    )
    db.add(redemption)
    db.commit()
    db.refresh(redemption)
    return redemption


def get_redemption(db: Session, redemption_id: int) -> Optional[models.Redemption]:
    return db.get(models.Redemption, redemption_id)


def list_redemptions(db: Session, family_id: Optional[int] = None, child_id: Optional[int] = None, limit: Optional[int] = LIST_LIMIT) -> List[models.Redemption]:
    query = db.query(models.Redemption).join(models.Redemption.child)
    if family_id is not None:
        query = query.filter(models.User.family_id == family_id)
    if child_id is not None:
        query = query.filter(models.Redemption.child_id == child_id)
    return query.order_by(models.Redemption.created_at.desc(), models.Redemption.id.desc()).limit(limit).all()


def fulfill_redemption(db: Session, redemption: models.Redemption) -> models.Redemption:
    if redemption.status != models.RedemptionStatus.fulfilled:
        redemption.status = models.RedemptionStatus.fulfilled
        redemption.fulfilled_at = utcnow()
        db.commit()
        db.refresh(redemption)
    return redemption


# ---------------------------------------------------------------- stats


def get_child_stats(db: Session, child_id: int) -> dict:
    events = db.query(models.CompletionEvent).filter(models.CompletionEvent.child_id == child_id).all()
    days = {as_utc(event.completed_at).date() for event in events}
    day = utcnow().date()
    if day not in days:
        day -= timedelta(days=1)  # today's streak is still alive until midnight
    streak = 0
    while day in days:
        streak += 1
        day -= timedelta(days=1)
    stars = sum(event.stars for event in events)
    spent = child_spent(db, child_id)
    stats = {"stars": stars, "spent": spent, "balance": stars - spent, "completed_count": len(events), "streak_days": streak}
    stats["badges"] = [{"key": key, "title": title, "emoji": emoji, "earned": bool(rule(stats))} for key, title, emoji, rule in BADGES]
    return stats


def current_status(task: models.Task) -> models.TaskStatus:
    """A recurring task's status is that of its current (newest) occurrence."""
    if task.task_type == models.TaskType.recurring and task.occurrences:
        return task.occurrences[0].status
    return task.status


def get_completion_stats(db: Session, family_id: int) -> dict:
    tasks = refresh_tasks(db, get_tasks_for_family(db, family_id))
    statuses = [current_status(task) for task in tasks]
    counts = {status: statuses.count(status) for status in models.TaskStatus}
    leaderboard = [
        {"child_id": child.id, "name": display_name(child), "avatar": child.avatar, "color": child.color, **get_child_stats(db, child.id)}
        for child in get_children(db, family_id)
    ]
    leaderboard.sort(key=lambda entry: entry["stars"], reverse=True)
    return {
        "total_tasks": len(tasks),
        "completed_tasks": counts[models.TaskStatus.completed],
        "pending_tasks": counts[models.TaskStatus.pending],
        "in_progress_tasks": counts[models.TaskStatus.in_progress],
        "failed_tasks": counts[models.TaskStatus.failed],
        "children": leaderboard,
    }


# ---------------------------------------------------------------- week and reminders


def week_view(db: Session, family_id: int, start: datetime) -> List[dict]:
    """Seven days from `start` (UTC midnight). Recurring tasks list each occurrence; other tasks list their due date."""
    end = start + timedelta(days=7)
    days = {(start + timedelta(days=offset)).date().isoformat(): [] for offset in range(7)}
    for task in refresh_tasks(db, get_tasks_for_family(db, family_id)):
        for assignment in task.assignments:
            if task.task_type == models.TaskType.rotating and not assignment.is_active:
                continue
            if task.task_type == models.TaskType.recurring:
                for occurrence in task.occurrences:
                    when = as_utc(occurrence.occurrence_date)
                    if start <= when < end:
                        days[when.date().isoformat()].append(
                            _week_item(task, assignment, occurrence.status, occurrence.awaiting_approval, occurrence.id, when)
                        )
            elif task.due_date and start <= as_utc(task.due_date) < end:
                due = as_utc(task.due_date)
                status = models.TaskStatus.completed if assignment.completed else task.status
                days[due.date().isoformat()].append(_week_item(task, assignment, status, assignment.awaiting_approval, None, due))
    return [{"date": day, "items": items} for day, items in days.items()]


def _week_item(task: models.Task, assignment: models.TaskAssignment, status, awaiting: bool, occurrence_id, due) -> dict:
    return {
        "task_id": task.id,
        "occurrence_id": occurrence_id,
        "title": task.title,
        "priority": task.priority,
        "child_id": assignment.child_id,
        "child_name": display_name(assignment.child),
        "status": status,
        "awaiting_approval": awaiting,
        "due_date": due,
    }


def due_soon_assignments(db: Session, now: datetime) -> List[models.TaskAssignment]:
    """Open one-off or rotating chores due in the next 24 hours that have not been reminded yet."""
    rows = (
        db.query(models.TaskAssignment)
        .join(models.TaskAssignment.task)
        .filter(
            models.Task.task_type != models.TaskType.recurring,
            models.Task.due_date.isnot(None),
            models.Task.due_date >= now,
            models.Task.due_date <= now + timedelta(hours=24),
            models.TaskAssignment.completed == False,  # noqa: E712
            models.TaskAssignment.awaiting_approval == False,  # noqa: E712
            models.TaskAssignment.reminded_at.is_(None),
        )
        .all()
    )
    return [a for a in rows if a.task.task_type != models.TaskType.rotating or a.is_active]


def open_occurrences(db: Session, now: datetime) -> List[models.TaskOccurrence]:
    """Open recurring chores whose period started in the last 24 hours and have not been reminded yet."""
    return (
        db.query(models.TaskOccurrence)
        .join(models.TaskOccurrence.task)
        .filter(
            models.Task.task_type == models.TaskType.recurring,
            models.TaskOccurrence.occurrence_date >= now - timedelta(hours=24),
            models.TaskOccurrence.occurrence_date <= now,
            models.TaskOccurrence.status != models.TaskStatus.completed,
            models.TaskOccurrence.awaiting_approval == False,  # noqa: E712
            models.TaskOccurrence.reminded_at.is_(None),
        )
        .all()
    )


# ---------------------------------------------------------------- allowance


def to_minor(amount: Decimal) -> int:
    """Money is stored as a whole number of hundredths, so sums and interest stay exact."""
    return int(amount.scaleb(2))


def from_minor(minor: int) -> Decimal:
    return Decimal(minor).scaleb(-2)


def period_bounds(period: str, today: date) -> tuple[date, date]:
    """First and last day of the week (Monday to Sunday) or the calendar month that contains `today`."""
    if period == "month":
        return today.replace(day=1), date(today.year, today.month, calendar.monthrange(today.year, today.month)[1])
    start = today - timedelta(days=today.weekday())
    return start, start + timedelta(days=6)


def allowance_view(db: Session, child: models.User) -> dict:
    """A kid's coins for the current period: one per star earned, plus the parent's good and bad changes."""
    start, end = period_bounds(child.allowance_period, utcnow().date())
    in_period = lambda when: start <= as_utc(when).date() <= end  # noqa: E731 - a one-line date filter
    events = db.query(models.CompletionEvent).filter(models.CompletionEvent.child_id == child.id).all()
    changes = (
        db.query(models.CoinChange)
        .filter(models.CoinChange.child_id == child.id)
        .order_by(models.CoinChange.created_at.desc(), models.CoinChange.id.desc())
        .all()
    )
    changes = [change for change in changes if in_period(change.created_at)]
    coins = sum(event.stars for event in events if in_period(event.completed_at))
    coins += sum(change.amount if change.kind == "good" else -change.amount for change in changes)
    target = child.allowance_target
    return {
        "target": target,
        "period": child.allowance_period,
        "amount": None if child.allowance_amount is None else from_minor(child.allowance_amount),
        "currency": child.currency,
        "coins": coins,
        "period_start": start.isoformat(),
        "period_end": end.isoformat(),
        "earned": target is not None and coins >= target,
        "changes": changes,
    }


# ---------------------------------------------------------------- money: cash flow and investments


def money_text(minor: int) -> str:
    """An amount for a message: 20, or 20.50. The sign is left to the wording around it."""
    amount = from_minor(abs(minor))
    return f"{amount:.0f}" if minor % 100 == 0 else f"{amount:.2f}"


def transaction_view(transaction: models.MoneyTransaction) -> dict:
    return {
        "id": transaction.id,
        "amount": from_minor(transaction.amount),
        "reason": transaction.reason,
        "status": transaction.status,
        "created_by_name": transaction.created_by_name,
        "created_by_role": transaction.created_by_role,
        "source": transaction.source,
        "created_at": transaction.created_at,
        "decided_by_name": transaction.decided_by_name,
        "decided_at": transaction.decided_at,
    }


def pending_money_requests(db: Session, child_id: int) -> int:
    return db.query(models.MoneyTransaction).filter(models.MoneyTransaction.child_id == child_id, models.MoneyTransaction.status == "pending").count()


def money_view(db: Session, child: models.User, limit: int = LIST_LIMIT) -> dict:
    """The cash flow log, newest first with every status (the newest `limit` lines). The balance is the sum of all the confirmed lines."""
    transactions = (
        db.query(models.MoneyTransaction)
        .filter(models.MoneyTransaction.child_id == child.id)
        .order_by(models.MoneyTransaction.created_at.desc(), models.MoneyTransaction.id.desc())
        .limit(limit)
        .all()
    )
    balance = (
        db.query(func.coalesce(func.sum(models.MoneyTransaction.amount), 0))
        .filter(models.MoneyTransaction.child_id == child.id, models.MoneyTransaction.status == "confirmed")
        .scalar()
    )
    return {"child_id": child.id, "currency": child.currency, "balance": from_minor(balance), "transactions": [transaction_view(t) for t in transactions]}


def add_transaction(
    db: Session, child: models.User, amount: int, reason: str, created_by: Optional[models.User], status: str, source: Optional[str] = None
) -> models.MoneyTransaction:
    """Add a line to the log. Lines are only ever added and decided, never edited or deleted."""
    transaction = models.MoneyTransaction(child_id=child.id, amount=amount, reason=reason, status=status, created_by_id=created_by and created_by.id, source=source)
    db.add(transaction)
    db.commit()
    db.refresh(transaction)
    return transaction


def period_label(period: str, start: date, end: date) -> str:
    if period == "month":
        return f"{calendar.month_name[start.month]} {start.year}"
    return f"week {start.day} {calendar.month_abbr[start.month]} to {end.day} {calendar.month_abbr[end.month]}"


def pay_allowance(db: Session, child: models.User) -> None:
    """Once per period, when the kid earned the goal: the parents owe them the allowance. No amount, no line."""
    if not child.allowance_amount:
        return
    view = allowance_view(db, child)
    source = f"allowance:{view['period_start']}"
    paid = db.query(models.MoneyTransaction).filter(models.MoneyTransaction.child_id == child.id, models.MoneyTransaction.source == source).count()
    if not paid:
        label = period_label(child.allowance_period, date.fromisoformat(view["period_start"]), date.fromisoformat(view["period_end"]))
        add_transaction(db, child, child.allowance_amount, f"Allowance earned ({label})", None, "confirmed", source)


def get_transaction(db: Session, transaction_id: int) -> Optional[models.MoneyTransaction]:
    return db.get(models.MoneyTransaction, transaction_id)


def decide_transaction(db: Session, transaction: models.MoneyTransaction, parent: models.User, approve: bool) -> models.MoneyTransaction:
    transaction.status = "confirmed" if approve else "declined"
    transaction.decided_by_id = parent.id
    transaction.decided_at = utcnow()
    db.commit()
    db.refresh(transaction)
    return transaction


def today() -> date:
    """The day interest is counted to (UTC). Tests replace this to fix the date."""
    return utcnow().date()


# Simple interest on a 365-day year: principal * (rate / 100) * days / 365, worked out on whole numbers
# (principal in hundredths, rate in 10,000ths of a percent) so nothing is ever rounded until the last step.
INTEREST_DIVISOR = 100 * 10_000 * 365


def interest(principal: int, rate: int, days: int) -> int:
    """Interest in hundredths, rounded half up."""
    return (2 * principal * rate * days + INTEREST_DIVISOR) // (2 * INTEREST_DIVISOR)


def investment_view(investment: models.Investment, now: date) -> dict:
    elapsed = min(max((now - investment.start_date).days, 0), (investment.end_date - investment.start_date).days)
    earned = interest(investment.principal, investment.annual_rate, elapsed)
    final = interest(investment.principal, investment.annual_rate, (investment.end_date - investment.start_date).days)
    status = "upcoming" if now < investment.start_date else "running" if now < investment.end_date else "matured"
    return {
        "id": investment.id,
        "name": investment.name,
        "principal": from_minor(investment.principal),
        "start_date": investment.start_date,
        "end_date": investment.end_date,
        "annual_rate": Decimal(investment.annual_rate).scaleb(-4),
        "created_at": investment.created_at,
        "earned": from_minor(earned),
        "current_value": from_minor(investment.principal + earned),
        "final_value": from_minor(investment.principal + final),
        "status": status,
    }


def investments_view(db: Session, child: models.User) -> dict:
    investments = (
        db.query(models.Investment)
        .filter(models.Investment.child_id == child.id)
        .order_by(models.Investment.start_date, models.Investment.id)
        .all()
    )
    items = [investment_view(i, today()) for i in investments]
    totals = {key: sum((item[key] for item in items), Decimal("0.00")) for key in ("principal", "current_value", "final_value")}
    return {"child_id": child.id, "currency": child.currency, "items": items, "totals": totals}


def save_investment(db: Session, investment: models.Investment, data: schemas.InvestmentIn) -> models.Investment:
    investment.name = data.name
    investment.principal = to_minor(data.principal)
    investment.start_date = data.start_date
    investment.end_date = data.end_date
    investment.annual_rate = int(data.annual_rate.scaleb(4))
    db.add(investment)
    db.commit()
    db.refresh(investment)
    return investment


def get_investment(db: Session, investment_id: int) -> Optional[models.Investment]:
    return db.get(models.Investment, investment_id)


def delete_investment(db: Session, investment: models.Investment) -> None:
    db.delete(investment)
    db.commit()


# ---------------------------------------------------------------- summaries


MISSION_KINDS = {models.TaskType.adhoc: "one_time", models.TaskType.recurring: "repeating", models.TaskType.rotating: "turns"}
OPEN_MISSIONS = 50


def mission_state(task: models.Task, child_id: int) -> Optional[tuple[str, Optional[datetime]]]:
    """How a mission stands for a kid, as the app shows it: ("todo" | "working" | "waiting" | "done", due date).
    None when it is not the kid's to do right now (a turn that is not theirs, a repeat not yet started or missed)."""
    mine = next((a for a in task.assignments if a.child_id == child_id), None)
    if mine is None:
        return None
    if task.task_type == models.TaskType.recurring:
        current = task.occurrences[0] if task.occurrences else None  # the newest occurrence is the current period
        if current is None or current.status == models.TaskStatus.failed:
            return None
        if current.status == models.TaskStatus.completed:
            return "done", None
        status, awaiting, due = current.status, current.awaiting_approval, current.occurrence_date
    elif task.task_type == models.TaskType.rotating and not mine.is_active:
        return None
    elif task.task_type == models.TaskType.adhoc and mine.completed:
        return "done", None
    else:
        status, awaiting, due = task.status, mine.awaiting_approval, task.due_date
    if awaiting:
        return "waiting", due
    return ("working" if status == models.TaskStatus.in_progress else "todo"), due


def missions_summary(tasks: List[models.Task], child_id: int) -> dict:
    """A kid's mission counts (overdue and due today leave out missions waiting for a parent) and their open missions,
    soonest due first, those without a due date last."""
    today_ = utcnow().date()
    counts = {"todo": 0, "working": 0, "waiting": 0, "done": 0, "overdue": 0, "due_today": 0}
    open_missions = []
    for task in tasks:
        state = mission_state(task, child_id)
        if state is None:
            continue
        status, due = state
        counts[status] += 1
        due = due and as_utc(due)
        if due and status in ("todo", "working"):
            counts["overdue"] += due.date() < today_
            counts["due_today"] += due.date() == today_
            status = "overdue" if due.date() < today_ else status
        if status != "done":
            open_missions.append({"task_id": task.id, "title": task.title, "kind": MISSION_KINDS[task.task_type], "due_date": due, "status": status})
    open_missions.sort(key=lambda m: (m["due_date"] is None, m["due_date"]))
    return {"counts": counts, "open": open_missions[:OPEN_MISSIONS]}


def allowance_summary(allowance: dict) -> dict:
    return {key: allowance[key] for key in ("target", "period", "coins", "earned", "amount")}


def investment_summaries(child: models.User, investments: dict) -> List[dict]:
    return [{**item, "currency": child.currency} for item in investments["items"]]


def waiting_approvals(tasks: List[models.Task], child_id: int) -> List[models.Task]:
    """The missions the kid asked a parent to approve, once for each occurrence of a repeating one."""
    waiting = []
    for task in tasks:
        if task.task_type == models.TaskType.recurring:
            asked = sum(o.awaiting_approval and o.completed_by == child_id for o in task.occurrences)
        else:
            asked = sum(a.awaiting_approval and a.child_id == child_id for a in task.assignments)
        waiting += [task] * asked
    return waiting


def family_summary(db: Session, family: models.Family) -> dict:
    """The parent's one-page overview: each kid's numbers, what waits for a parent, and the investments."""
    now = utcnow()
    tasks = refresh_tasks(db, get_tasks_for_family(db, family.id))
    kids = sorted(get_children(db, family.id), key=lambda kid: (display_name(kid).casefold(), kid.id))
    since = (now - timedelta(days=6)).replace(hour=0, minute=0, second=0, microsecond=0)  # the last 7 days, today included
    week = dict(
        db.query(models.CompletionEvent.child_id, func.count())
        .filter(models.CompletionEvent.child_id.in_([kid.id for kid in kids]), models.CompletionEvent.completed_at >= since)
        .group_by(models.CompletionEvent.child_id)
        .all()
    )
    summary = {"generated_at": now, "family_name": family.name, "kids": [], "completed_last_7_days": [], "investments": []}
    attention = {"approvals": [], "reward_requests": [], "money_requests": [], "mission_ideas": 0, "reward_ideas": 0}
    for kid in kids:
        name, stats, money, investments = display_name(kid), get_child_stats(db, kid.id), money_view(db, kid), investments_view(db, kid)
        summary["kids"].append(
            {
                "child_id": kid.id,
                "name": name,
                "avatar": kid.avatar,
                "currency": kid.currency,
                "stars_earned": stats["stars"],
                "stars_spent": stats["spent"],
                "stars_balance": stats["balance"],
                "streak_days": stats["streak_days"],
                "badges_earned": sum(badge["earned"] for badge in stats["badges"]),
                "missions": missions_summary(tasks, kid.id)["counts"],
                "allowance": allowance_summary(allowance_view(db, kid)),
                "money_balance": money["balance"],
                "investments_current_value": investments["totals"]["current_value"],
                "investments_final_value": investments["totals"]["final_value"],
            }
        )
        attention["approvals"] += [{"child_name": name, "mission_title": task.title, "task_id": task.id} for task in waiting_approvals(tasks, kid.id)]
        attention["money_requests"] += [{"child_name": name, **{key: t[key] for key in ("amount", "reason", "created_at")}} for t in money["transactions"] if t["status"] == "pending"]
        summary["completed_last_7_days"].append({"child_name": name, "count": week.get(kid.id, 0)})
        summary["investments"] += [{**item, "child_name": name} for item in investment_summaries(kid, investments)]
    attention["reward_requests"] = [
        {"child_name": r.child_name, "reward_name": r.reward_name, "created_at": r.created_at}
        for r in list_redemptions(db, family_id=family.id, limit=None)
        if r.status == models.RedemptionStatus.requested
    ]
    attention["mission_ideas"] = db.query(models.TaskSuggestion).filter(models.TaskSuggestion.family_id == family.id).count()
    attention["reward_ideas"] = db.query(models.RewardSuggestion).filter(models.RewardSuggestion.family_id == family.id).count()
    return {**summary, "attention": attention}


def child_summary(db: Session, child: models.User) -> dict:
    """The kid's one-page overview of their own stars, missions, allowance, money, investments and rewards."""
    stats, money = get_child_stats(db, child.id), money_view(db, child)
    redemptions = list_redemptions(db, child_id=child.id, limit=None)
    return {
        "generated_at": utcnow(),
        "name": display_name(child),
        "currency": child.currency,
        "stars": {
            "earned": stats["stars"],
            "spent": stats["spent"],
            "balance": stats["balance"],
            "streak_days": stats["streak_days"],
            "badges_earned": sum(badge["earned"] for badge in stats["badges"]),
            "badges_total": len(stats["badges"]),
        },
        "missions": missions_summary(refresh_tasks(db, get_tasks_for_child(db, child.id)), child.id),
        "allowance": allowance_summary(allowance_view(db, child)),
        "money": {
            "balance": money["balance"],
            "pending_count": sum(t["status"] == "pending" for t in money["transactions"]),
            "recent": money["transactions"][:5],
        },
        "investments": investment_summaries(child, investments_view(db, child)),
        "rewards": {
            "waiting": [r for r in redemptions if r.status == models.RedemptionStatus.requested],
            "redeemed_count": sum(r.status == models.RedemptionStatus.fulfilled for r in redemptions),
        },
    }


# ---------------------------------------------------------------- inbox, announcements and email settings


def notify(
    db: Session,
    recipient_ids: Iterable[int],
    kind: str,
    title: str,
    body: str,
    sender_id: Optional[int] = None,
    task_id: Optional[int] = None,
    reward_id: Optional[int] = None,
    quote: Optional[str] = None,
    redemption_id: Optional[int] = None,
    occurrence_id: Optional[int] = None,
    transaction_id: Optional[int] = None,
) -> None:
    """Put one notification in each recipient's inbox, then commit."""
    for recipient_id in recipient_ids:
        db.add(
            models.Notification(
                recipient_id=recipient_id,
                sender_id=sender_id,
                kind=kind,
                title=title[:120],
                body=body[:1000],
                task_id=task_id,
                reward_id=reward_id,
                quote=quote,
                redemption_id=redemption_id,
                occurrence_id=occurrence_id,
                transaction_id=transaction_id,
            )
        )
    db.commit()


# What a parent can do from the inbox, by kind of notification.
NOTIFICATION_ACTIONS = {
    "approval_request": ["approve", "decline"],
    "reward_request": ["fulfill"],
    "money_request": ["approve", "decline"],
}


def pending_request(db: Session, notification: models.Notification):
    """What a request notification is about while it still waits for a decision (the assignment, occurrence,
    redemption or transaction), otherwise None."""
    if notification.kind == "approval_request":
        task = notification.task_id and db.get(models.Task, notification.task_id)
        if not task:
            return None
        if notification.occurrence_id is not None:
            occurrence = db.get(models.TaskOccurrence, notification.occurrence_id)
            waiting = occurrence and occurrence.task_id == task.id and occurrence.awaiting_approval and occurrence.completed_by == notification.sender_id
            return occurrence if waiting else None
        return next((a for a in task.assignments if a.child_id == notification.sender_id and a.awaiting_approval), None)
    if notification.kind == "reward_request":
        redemption = notification.redemption_id and db.get(models.Redemption, notification.redemption_id)
        return redemption if redemption and redemption.status == models.RedemptionStatus.requested else None
    transaction = notification.transaction_id and db.get(models.MoneyTransaction, notification.transaction_id)
    return transaction if transaction and transaction.status == "pending" else None


def with_actions(db: Session, notification: models.Notification) -> models.Notification:
    """Set the notification's `actions`: the ones that are still possible right now."""
    can_act = notification.kind in NOTIFICATION_ACTIONS and pending_request(db, notification)
    notification.actions = NOTIFICATION_ACTIONS[notification.kind] if can_act else []
    return notification


def list_notifications(db: Session, user_id: int, archived: bool, limit: int = LIST_LIMIT) -> List[models.Notification]:
    wanted = "archived" if archived else "active"
    notifications = (
        db.query(models.Notification)
        .filter(models.Notification.recipient_id == user_id, models.Notification.status == wanted)
        .order_by(models.Notification.created_at.desc(), models.Notification.id.desc())
        .limit(limit)
        .all()
    )
    return [with_actions(db, n) for n in notifications]


def set_notification_status(db: Session, notification: models.Notification, status: str) -> models.Notification:
    notification.status = status
    db.commit()
    db.refresh(notification)
    return with_actions(db, notification)


def allowance_newly_earned(db: Session, child: models.User) -> bool:
    """True when the kid has reached the target and nobody has been told about it yet this period."""
    view = allowance_view(db, child)
    if not view["earned"]:
        return False
    start = date.fromisoformat(view["period_start"])
    told = db.query(models.Notification).filter(models.Notification.recipient_id == child.id, models.Notification.kind == "allowance_earned").all()
    return not any(as_utc(note.created_at).date() >= start for note in told)


def list_announcements(db: Session, family_id: int) -> List[models.Announcement]:
    return (
        db.query(models.Announcement)
        .filter(models.Announcement.family_id == family_id)
        .order_by(models.Announcement.created_at.desc(), models.Announcement.id.desc())
        .all()
    )


EMAIL_SETTINGS = {
    "mission_done": "email_mission_done",
    "approval_requests": "email_approval_requests",
    "reward_requests": "email_reward_requests",
    "announcements": "email_announcements",
    "allowance": "email_allowance",
}


def email_settings(user: models.User) -> dict:
    return {key: getattr(user, column) for key, column in EMAIL_SETTINGS.items()}


def save_email_settings(db: Session, user: models.User, settings: dict) -> None:
    for key, value in settings.items():
        setattr(user, EMAIL_SETTINGS[key], value)
    db.commit()
