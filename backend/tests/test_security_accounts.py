"""Accounts under attack: pruning, tokens, usernames, who owns a family, password hashing, the admin bootstrap."""

import hashlib
import hmac
import logging
import os
import subprocess
import sys
from datetime import timedelta

import pytest
from passlib.hash import pbkdf2_sha256
from sqlalchemy import create_engine, text
from sqlalchemy.pool import StaticPool

from app import auth, crud, database, main, models
from app.timeutil import as_utc, utcnow
from conftest import PASSWORD, login, make_user

CRON = {"X-Reminder-Token": "cron-secret"}


def run_cron(client):
    return client.post("/api/internal/reminders", headers=CRON)


def add_parent(client, headers, name="dad", **fields):
    body = {"full_name": name.title(), "email": f"{name}@example.com", "username": name, "password": PASSWORD, **fields}
    return client.post("/api/parent/parents", json=body, headers=headers)


def verification_token(sent_emails, email):
    return next(args[2] for name, args in reversed(sent_emails) if name == "send_verification" and args[0] == email)


@pytest.fixture()
def cron(monkeypatch):
    monkeypatch.setenv("REMINDER_TOKEN", "cron-secret")


# ---------------------------------------------------------------- S-04: real accounts are not deleted


def test_a_long_standing_parent_who_changes_their_email_is_not_deleted_with_their_missions(client, db, family, cron, sent_emails):
    old = utcnow() - timedelta(days=90)
    db.query(models.User).filter(models.User.id == family["parent"]).update({"created_at": old})
    db.commit()
    client.post("/api/parent/tasks", json={"title": "Dishes", "assignee_ids": family["kids"][:1]}, headers=family["parent_h"])
    assert client.put("/api/me/profile", json={"email": "mom-new@example.com"}, headers=family["parent_h"]).json()["email_verified"] is False

    run_cron(client)

    assert db.get(models.User, family["parent"]) is not None
    assert [t["title"] for t in client.get("/api/parent/tasks", headers=family["parent_h"]).json()] == ["Dishes"]


def test_the_week_counts_from_when_the_account_became_unverified(client, db, family, cron, sent_emails):
    db.get(models.User, family["parent"]).created_at = utcnow() - timedelta(days=90)
    db.commit()
    client.post("/api/parent/tasks", json={"title": "Dishes", "assignee_ids": family["kids"][:1]}, headers=family["parent_h"])
    client.put("/api/me/profile", json={"email": "mom-new@example.com"}, headers=family["parent_h"])
    parent = db.get(models.User, family["parent"])
    assert utcnow() - as_utc(parent.unverified_since) < timedelta(minutes=1)

    run_cron(client)
    assert db.get(models.User, family["parent"]) is not None

    parent.unverified_since = utcnow() - timedelta(days=8)  # a week has passed without confirming...
    db.commit()
    run_cron(client)
    assert db.get(models.User, family["parent"]) is not None  # ...but this parent made missions: never removed, even so
    db.query(models.Task).delete()
    db.commit()
    run_cron(client)
    assert db.get(models.User, family["parent"]) is None


def test_unconfirmed_accounts_with_stars_or_money_are_kept_and_kids_are_never_pruned(client, db, family, cron):
    stale = utcnow() - timedelta(days=30)
    others = {name: make_user(db, name, models.UserRole.parent) for name in ("quiet", "banker", "starred", "lender")}
    kid = make_user(db, "waiting", models.UserRole.child)
    for user in (*others.values(), kid):
        user.email_verified, user.unverified_since = False, stale
    db.add(models.MoneyTransaction(child_id=family["kids"][0], amount=100, reason="x", status="confirmed", created_by_id=others["banker"].id))
    db.add(models.MoneyTransaction(child_id=family["kids"][0], amount=100, reason="x", status="confirmed", decided_by_id=others["lender"].id))
    db.add(models.CompletionEvent(child_id=others["starred"].id, task_id=None, task_title="x", stars=1, completed_at=utcnow()))
    db.commit()

    run_cron(client)

    assert {u.username for u in db.query(models.User).all()} >= {"banker", "lender", "starred", "waiting"}
    assert db.query(models.User).filter(models.User.username == "quiet").count() == 0


def test_accounts_that_start_unverified_are_dated_and_confirming_clears_the_date(client, db, family, sent_emails):
    owner_h = family["parent_h"]
    dad = add_parent(client, owner_h).json()
    signup = client.post("/api/auth/signup", json={"family_name": "Rivera", "full_name": "Maria", "email": "maria@example.com", "password": "long-enough"})
    assert signup.status_code == 200
    code = client.get("/api/family", headers=owner_h).json()["invite_code"]
    joined = client.post("/api/auth/join", json={"invite_code": code, "role": "parent", "full_name": "Eve", "email": "eve@example.com", "password": "long-enough"})
    assert joined.status_code == 200

    for email in ("dad@example.com", "maria@example.com", "eve@example.com"):
        assert crud.get_user_by_email(db, email).unverified_since is not None
    assert db.get(models.User, family["parent"]).unverified_since is None

    assert client.post("/api/auth/verify-email", json={"token": verification_token(sent_emails, "dad@example.com")}).status_code == 200
    db.expire_all()
    assert db.get(models.User, dad["id"]).unverified_since is None and db.get(models.User, dad["id"]).email_verified is True


def test_removing_a_parent_keeps_the_familys_missions(client, db, family):
    add_parent(client, family["parent_h"])
    dad_h = None
    dad = crud.get_user_by_username(db, "dad")
    crud.mark_verified(dad)
    db.commit()
    dad_h = login(client, "dad")
    made = client.post("/api/parent/tasks", json={"title": "Dishes", "assignee_ids": family["kids"][:1]}, headers=dad_h).json()
    assert made["created_by"] == dad.id

    assert client.delete(f"/api/parent/members/{dad.id}", headers=family["parent_h"]).status_code == 200

    tasks = client.get("/api/parent/tasks", headers=family["parent_h"]).json()
    assert [(t["title"], t["created_by"]) for t in tasks] == [("Dishes", family["parent"])]
    assert db.query(models.TaskEvent).count() == 1


def test_an_admin_deleting_a_parent_keeps_the_missions_with_another_parent_and_refuses_the_last_one(client, db, family):
    make_user(db, "boss", models.UserRole.admin)
    admin_h = login(client, "boss")
    dad = make_user(db, "dad", models.UserRole.parent, family_id=family["family_id"])
    client.post("/api/parent/tasks", json={"title": "Dishes", "assignee_ids": family["kids"][:1]}, headers=family["parent_h"])

    assert client.delete(f"/api/admin/users/{family['parent']}", headers=admin_h).status_code == 200
    assert [(t.title, t.created_by) for t in db.query(models.Task).all()] == [("Dishes", dad.id)]

    refused = client.delete(f"/api/admin/users/{dad.id}", headers=admin_h)
    assert refused.status_code == 400 and "last parent" in refused.json()["detail"]
    assert db.query(models.Task).count() == 1


def test_the_database_upgrade_starts_the_week_now_and_names_the_first_parent_of_each_family_owner():
    legacy = create_engine("sqlite://", poolclass=StaticPool)
    with legacy.begin() as conn:
        conn.execute(text("CREATE TABLE families (id INTEGER PRIMARY KEY, name VARCHAR, invite_code VARCHAR, created_at DATETIME)"))
        conn.execute(text("CREATE TABLE users (id INTEGER PRIMARY KEY, email VARCHAR, username VARCHAR, hashed_password VARCHAR, role VARCHAR, "
                          "family_id INTEGER, email_verified BOOLEAN NOT NULL DEFAULT 1, created_at DATETIME)"))
        conn.execute(text("INSERT INTO families (id, name, invite_code) VALUES (1, 'Smiths', 'a'), (2, 'Kids only', 'b'), (3, 'Joneses', 'c')"))
        conn.execute(text(
            "INSERT INTO users (id, email, role, family_id, email_verified, created_at) VALUES "
            "(1, 'kid@x.com', 'child', 1, 1, '2020-01-01'), (2, 'dad@x.com', 'parent', 1, 1, '2020-01-01'), (3, 'mom@x.com', 'parent', 1, 0, '2020-01-01'), "
            "(4, 'kid2@x.com', 'child', 2, 1, '2020-01-01'), (5, 'old@x.com', 'parent', 3, 0, '2019-01-01')"
        ))

    database.init_db(legacy)

    with legacy.connect() as conn:
        owners = dict(conn.execute(text("SELECT id, owner_id FROM families")).all())
        since = dict(conn.execute(text("SELECT id, unverified_since FROM users")).all())
    assert owners == {1: 2, 2: None, 3: 5}
    assert since[1] is None and since[2] is None and since[3] is not None and since[5] is not None
    assert str(since[5]).startswith(str(utcnow().year))  # now, not the account's 2019 creation date: nobody is removed right after the deploy


# ---------------------------------------------------------------- S-21: a verification link belongs to one address


def test_a_verification_link_stops_working_when_the_email_is_changed(client, db, family, sent_emails):
    add_parent(client, family["parent_h"])
    dad = crud.get_user_by_username(db, "dad")
    first_link = verification_token(sent_emails, "dad@example.com")

    changed = client.put(f"/api/parent/members/{dad.id}", json={"email": "newdad@example.com"}, headers=family["parent_h"])
    assert changed.status_code == 200

    assert client.post("/api/auth/verify-email", json={"token": first_link}).status_code == 400  # the old address is not confirmed by it
    assert db.get(models.User, dad.id).email_verified is False
    assert client.post("/api/auth/verify-email", json={"token": verification_token(sent_emails, "newdad@example.com")}).status_code == 200
    db.expire_all()
    assert db.get(models.User, dad.id).email_verified is True


def test_a_link_without_an_address_claim_is_refused(client, db, family):
    add_parent(client, family["parent_h"])
    dad = crud.get_user_by_username(db, "dad")
    bare = auth._encode(dad.id, dad.token_version, "verify", timedelta(days=1))

    assert client.post("/api/auth/verify-email", json={"token": bare}).status_code == 400
    kid_without_email = db.get(models.User, family["kids"][0])
    kid_without_email.email = None
    db.commit()
    assert client.post("/api/auth/verify-email", json={"token": auth.create_verify_token(kid_without_email.id, 0, "x@example.com")}).status_code == 400


# ---------------------------------------------------------------- S-08: a username never looks like an email address


@pytest.mark.parametrize("username", ["victim@example.com", "a@b", "ab", "x" * 41, "has space", "ünïcode", "semi;colon"])
def test_usernames_that_look_like_emails_or_break_the_rules_are_refused(client, family, username):
    owner_h = family["parent_h"]
    code = client.get("/api/family", headers=owner_h).json()["invite_code"]
    attempts = [
        client.post("/api/auth/signup", json={"family_name": "F", "full_name": "M", "email": "m@example.com", "username": username, "password": "long-enough"}),
        client.post("/api/auth/join", json={"invite_code": code, "role": "child", "full_name": "K", "username": username, "password": "long-enough"}),
        client.post("/api/parent/children", json={"full_name": "K", "username": username, "password": "long-enough"}, headers=owner_h),
        client.post("/api/parent/parents", json={"full_name": "D", "email": "d@example.com", "username": username, "password": "long-enough"}, headers=owner_h),
        client.put("/api/me/profile", json={"username": username}, headers=owner_h),
        client.put(f"/api/parent/members/{family['kids'][0]}", json={"username": username}, headers=owner_h),
    ]
    assert [r.status_code for r in attempts] == [422] * 6
    assert "username" in attempts[0].text


def test_ordinary_usernames_are_accepted_and_trimmed(client, family):
    for username, stored in (("  ann.b_c-1  ", "ann.b_c-1"), ("A" * 40, "A" * 40), ("bob", "bob")):
        response = client.post("/api/parent/children", json={"full_name": "K", "username": username, "password": "long-enough"}, headers=family["parent_h"])
        assert response.status_code == 200 and response.json()["username"] == stored


def test_an_email_address_always_beats_a_username_that_matches_it(client, db):
    # A username with an @ made before the rule (and before the owner of that address signed up): it keeps working
    # for sign-in, except under someone else's email address.
    squatter = crud.add_user(db, email="squatter@example.com", username="bob@example.com", full_name="S", password="squat-pass-1", role=models.UserRole.parent)
    owner = make_user(db, "bob", models.UserRole.parent)  # bob@example.com
    legacy = crud.add_user(db, email="legacy@example.com", username="old@name", full_name="L", password="legacy-pass-1", role=models.UserRole.parent)

    assert client.get("/api/me", headers=login(client, "bob@example.com")).json()["id"] == owner.id
    assert client.post("/api/token", data={"username": "bob@example.com", "password": "squat-pass-1"}).status_code == 401
    assert client.get("/api/me", headers=login(client, "squatter@example.com", "squat-pass-1")).json()["id"] == squatter.id
    assert client.get("/api/me", headers=login(client, "old@name", "legacy-pass-1")).json()["id"] == legacy.id


def test_an_email_cannot_equal_a_username_and_a_username_cannot_equal_an_email(client, db, family):
    crud.add_user(db, email="holder@example.com", username="old@name", full_name="L", password="legacy-pass-1", role=models.UserRole.parent)
    taken = client.post("/api/auth/signup", json={"family_name": "F", "full_name": "M", "email": "OLD@name.example", "password": "long-enough"})
    assert taken.status_code == 200  # a different address

    body = {"family_name": "F", "full_name": "M", "email": "old@name.com", "password": "long-enough"}
    crud.add_user(db, email=None, username="old@name.com", full_name="L2", password="legacy-pass-2", role=models.UserRole.parent)
    assert client.post("/api/auth/signup", json=body).status_code == 400  # that address is somebody's username
    assert crud.find_identity_conflict(db, None, "holder@example.com") is True  # a username equal to somebody's email
    assert crud.find_identity_conflict(db, "free@example.com", "free-name") is False
    assert crud.find_identity_conflict(db, "holder@example.com", None, exclude_id=crud.get_user_by_email(db, "holder@example.com").id) is False


# ---------------------------------------------------------------- S-09: one owner per family


def test_the_first_parent_owns_the_family_and_everybody_else_does_not(client, db, family):
    make_user(db, "boss", models.UserRole.admin)
    add_parent(client, family["parent_h"])
    dad = crud.get_user_by_username(db, "dad")
    crud.mark_verified(dad)
    db.commit()

    me = client.get("/api/me", headers=family["parent_h"]).json()
    assert me["is_family_owner"] is True
    assert client.get("/api/family", headers=family["parent_h"]).json()["owner_id"] == family["parent"]
    assert client.get("/api/me", headers=login(client, "dad")).json()["is_family_owner"] is False
    assert client.get("/api/family", headers=login(client, "dad")).json()["owner_id"] == family["parent"]
    assert client.get("/api/me", headers=family["kid_h"][0]).json()["is_family_owner"] is False
    assert client.get("/api/me", headers=login(client, "boss")).json()["is_family_owner"] is False


def test_a_parent_who_is_not_the_owner_cannot_touch_the_other_parents(client, db, family):
    add_parent(client, family["parent_h"])
    dad = crud.get_user_by_username(db, "dad")
    crud.mark_verified(dad)
    db.commit()
    dad_h = login(client, "dad")
    owner = family["parent"]

    # The attack: a peer parent edits or removes the owner (or locks them out).
    assert client.put(f"/api/parent/members/{owner}", json={"full_name": "Hacked", "email": "evil@example.com"}, headers=dad_h).status_code == 403
    assert client.delete(f"/api/parent/members/{owner}", headers=dad_h).status_code == 403
    assert client.put(f"/api/parent/members/{owner}/password", json={"password": "hacked-pass-1"}, headers=dad_h).status_code == 400
    assert db.get(models.User, owner).full_name == "Mom" and db.get(models.User, owner).email == "parent@example.com"
    login(client, "parent")

    # Kids and themselves are still theirs to manage.
    assert client.put(f"/api/parent/members/{family['kids'][0]}", json={"full_name": "Annie"}, headers=dad_h).status_code == 200
    assert client.put("/api/me/profile", json={"full_name": "Daddy"}, headers=dad_h).status_code == 200
    assert client.put(f"/api/parent/members/{family['kids'][0]}/password", json={"password": "new-kid-pass"}, headers=dad_h).status_code == 200
    assert client.delete(f"/api/parent/members/{family['kids'][2]}", headers=dad_h).status_code == 200
    # The owner manages the other parent.
    assert client.put(f"/api/parent/members/{dad.id}", json={"full_name": "Dad B"}, headers=family["parent_h"]).json()["full_name"] == "Dad B"
    assert client.delete(f"/api/parent/members/{dad.id}", headers=family["parent_h"]).status_code == 200


def test_only_the_owner_can_renew_the_invite_code_and_the_old_code_stops_working(client, db, family):
    add_parent(client, family["parent_h"])
    crud.mark_verified(crud.get_user_by_username(db, "dad"))
    db.commit()
    old_code = client.get("/api/family", headers=family["parent_h"]).json()["invite_code"]
    url = "/api/parent/family/invite-code/regenerate"

    assert client.post(url, headers=login(client, "dad")).status_code == 403
    assert client.post(url, headers=family["kid_h"][0]).status_code == 403
    assert client.post(url).status_code == 401
    assert client.get("/api/family", headers=family["parent_h"]).json()["invite_code"] == old_code

    renewed = client.post(url, headers=family["parent_h"])
    assert renewed.status_code == 200
    new_code = renewed.json()["invite_code"]
    assert new_code != old_code and renewed.json()["owner_id"] == family["parent"] and len(renewed.json()["members"]) == 5
    join = {"role": "child", "full_name": "Ted", "password": "long-enough"}
    assert client.post("/api/auth/join", json={**join, "invite_code": old_code}).status_code == 400
    assert client.post("/api/auth/join", json={**join, "invite_code": new_code}).status_code == 200


def test_ownership_passes_to_the_longest_standing_parent_when_the_owner_goes(client, db, family):
    make_user(db, "boss", models.UserRole.admin)
    admin_h = login(client, "boss")
    eve = make_user(db, "eve", models.UserRole.parent, family_id=family["family_id"])
    dad = make_user(db, "dad", models.UserRole.parent, family_id=family["family_id"])
    eve.created_at, dad.created_at = utcnow() - timedelta(days=1), utcnow() - timedelta(days=5)
    db.commit()

    assert client.delete(f"/api/admin/users/{family['parent']}", headers=admin_h).status_code == 200

    db.expire_all()
    assert db.get(models.Family, family["family_id"]).owner_id == dad.id
    assert client.get("/api/me", headers=login(client, "dad")).json()["is_family_owner"] is True
    # An admin who turns the owner into a kid passes ownership on too.
    assert client.put(f"/api/admin/users/{dad.id}", json={"role": "child"}, headers=admin_h).status_code == 200
    db.expire_all()
    assert db.get(models.Family, family["family_id"]).owner_id == eve.id
    # A family without any parent has no owner.
    crud.delete_user(db, eve)
    db.expire_all()
    assert db.get(models.Family, family["family_id"]).owner_id is None


def test_the_owner_cannot_remove_themselves_through_the_members_endpoint(client, family):
    assert client.delete(f"/api/parent/members/{family['parent']}", headers=family["parent_h"]).status_code == 404


def test_an_admin_made_parent_becomes_the_owner_of_a_family_that_had_none(client, db):
    family_id = crud.create_family(db, "Empty").id
    parent = make_user(db, "first", models.UserRole.parent, family_id=family_id)
    assert db.get(models.Family, family_id).owner_id == parent.id


# ---------------------------------------------------------------- S-12: password hashing


def test_production_hashes_with_600000_rounds_unless_the_test_configuration_lowers_it():
    code = "from app import auth; print(auth.PBKDF2_ROUNDS, auth.DUMMY_HASH.split('$')[2])"
    env = {key: value for key, value in os.environ.items() if key != "TASKER_PBKDF2_ROUNDS"}
    default = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, env=env, cwd=os.path.join(os.path.dirname(__file__), ".."), check=True)
    assert default.stdout.split() == ["600000", "600000"]
    assert auth.PBKDF2_ROUNDS == 1000 and auth.DUMMY_HASH.split("$")[2] == "1000"  # this suite only


def test_an_old_weaker_hash_still_works_and_is_replaced_at_the_next_successful_login(client, db):
    kid = make_user(db, "kid", models.UserRole.child)
    kid.hashed_password = pbkdf2_sha256.using(rounds=100).hash(PASSWORD)
    db.commit()
    version = kid.token_version

    assert client.post("/api/token", data={"username": "kid", "password": "wrong-pass-1"}).status_code == 401
    db.refresh(kid)
    assert kid.hashed_password.split("$")[2] == "100"  # a failed login upgrades nothing

    login(client, "kid")

    db.refresh(kid)
    assert kid.hashed_password.split("$")[2] == str(auth.PBKDF2_ROUNDS) and kid.token_version == version
    login(client, "kid")  # the new hash works, and is not replaced again
    stored = kid.hashed_password
    db.refresh(kid)
    assert kid.hashed_password == stored


def test_an_unknown_user_and_an_unusable_hash_cost_a_full_hash_check_too(client, db, monkeypatch):
    kid = make_user(db, "kid", models.UserRole.child)
    broken = make_user(db, "broken", models.UserRole.child)
    broken.hashed_password = "not-a-hash"
    db.commit()
    checked = []
    real_update, real_verify = auth.pwd_context.verify_and_update, auth.pwd_context.verify
    monkeypatch.setattr(auth.pwd_context, "verify_and_update", lambda secret, hashed: checked.append(hashed) or real_update(secret, hashed))
    monkeypatch.setattr(auth.pwd_context, "verify", lambda secret, hashed: checked.append(hashed) or real_verify(secret, hashed))

    assert client.post("/api/token", data={"username": "nobody", "password": PASSWORD}).status_code == 401
    assert checked == [auth.DUMMY_HASH]
    checked.clear()
    assert client.post("/api/token", data={"username": "broken", "password": PASSWORD}).status_code == 401
    assert checked == ["not-a-hash", auth.DUMMY_HASH]
    checked.clear()
    assert client.post("/api/token", data={"username": "kid", "password": "nope-nope"}).status_code == 401
    assert checked == [kid.hashed_password]
    assert auth.verify_password(PASSWORD, "not-a-hash") is False and auth.verify_password(PASSWORD, None) is False


# ---------------------------------------------------------------- S-14, S-23: the admin account


def test_the_remembered_admin_password_is_a_keyed_hmac_and_the_old_bare_hash_is_migrated(db, client, monkeypatch):
    monkeypatch.setenv("ADMIN_PASSWORD", "env-password-12")
    main.create_default_admin(db)
    expected = hmac.new(auth.SECRET_KEY.encode(), b"env-password-12", hashlib.sha256).hexdigest()
    assert crud.get_app_secret(db, "admin_password_fingerprint") == expected != hashlib.sha256(b"env-password-12").hexdigest()

    # A database from the previous release: the bare SHA-256 is replaced, and a password changed in the app survives.
    crud.set_password(db, crud.get_user_by_username(db, "admin"), "in-app-pass-12")
    crud.set_app_secret(db, "admin_password_fingerprint", hashlib.sha256(b"env-password-12").hexdigest())
    main.create_default_admin(db)
    assert crud.get_app_secret(db, "admin_password_fingerprint") == expected
    login(client, "admin", "in-app-pass-12")
    assert client.post("/api/token", data={"username": "admin", "password": "env-password-12"}).status_code == 401


def test_an_admin_password_that_already_matches_is_not_reset(db, client, monkeypatch):
    make_user(db, "admin", models.UserRole.admin, password="same-password-12")
    headers = login(client, "admin", "same-password-12")
    monkeypatch.setenv("ADMIN_PASSWORD", "same-password-12")

    main.create_default_admin(db)  # no remembered value yet, but the password is already right

    assert client.get("/api/me", headers=headers).status_code == 200  # the session was not signed out
    assert crud.get_app_secret(db, "admin_password_fingerprint")


def test_the_jwt_secret_is_not_stored_when_it_is_configured(db, monkeypatch):
    monkeypatch.setenv("TASKER_SECRET_KEY", "configured-secret")
    monkeypatch.setattr(auth, "SECRET_KEY", "configured-secret")
    monkeypatch.setenv("ADMIN_PASSWORD", "env-password-12")
    main.startup()
    assert crud.get_app_secret(db, "jwt_secret") is None
    assert crud.get_app_secret(db, "admin_password_fingerprint") == hmac.new(b"configured-secret", b"env-password-12", hashlib.sha256).hexdigest()


def test_an_admin_keeps_working_when_somebody_else_already_has_the_admin_username(db, client, monkeypatch):
    admin = make_user(db, "boss", models.UserRole.admin)
    admin.email = "admin@example.com"
    crud.add_user(db, email="other@example.com", username="admin", full_name="Other", password=PASSWORD, role=models.UserRole.parent)
    db.commit()
    monkeypatch.setenv("ADMIN_EMAIL", "admin@example.com")

    main.create_default_admin(db)

    db.refresh(admin)
    assert (admin.username, admin.role) == ("boss", models.UserRole.admin) and crud.get_user_by_username(db, "admin").role == models.UserRole.parent


def test_a_short_admin_password_is_refused_and_a_random_one_is_made(db, client, monkeypatch, caplog):
    monkeypatch.setenv("ADMIN_PASSWORD", "short-pass1")  # 11 characters
    with caplog.at_level(logging.WARNING, logger="tasker"):
        main.create_default_admin(db)

    assert "shorter than 12 characters" in caplog.text and "generated password" in caplog.text
    assert client.post("/api/token", data={"username": "admin", "password": "short-pass1"}).status_code == 401
    monkeypatch.setenv("ADMIN_PASSWORD", "long-pass-123")  # 13 characters: applied as a reset
    main.create_default_admin(db)
    login(client, "admin", "long-pass-123")
    monkeypatch.setenv("ADMIN_PASSWORD", "short-pass1")  # a short value leaves the working password alone
    main.create_default_admin(db)
    login(client, "admin", "long-pass-123")


@pytest.mark.parametrize("app_env", ["production", "prod", "PRODUCTION"])
def test_production_needs_an_explicit_admin_email_or_no_admin_is_made(db, monkeypatch, caplog, app_env):
    monkeypatch.setenv("APP_ENV", app_env)
    monkeypatch.setenv("ADMIN_PASSWORD", "long-pass-123")
    with caplog.at_level(logging.WARNING, logger="tasker"):
        main.create_default_admin(db)

    assert db.query(models.User).count() == 0 and "ADMIN_EMAIL is not set" in caplog.text
    monkeypatch.setenv("ADMIN_EMAIL", "owner@family.example")
    main.create_default_admin(db)
    assert crud.get_user_by_email(db, "owner@family.example").role == models.UserRole.admin


def test_nobody_is_promoted_to_admin_for_being_called_admin(db, client, monkeypatch, caplog):
    monkeypatch.setenv("ADMIN_PASSWORD", "long-pass-123")
    squatter = crud.add_user(db, email="someone@example.com", username="admin", full_name="admin", password=PASSWORD, role=models.UserRole.parent)
    legacy = crud.add_user(db, email="admin@tasker.local", username="legacy", full_name="Legacy", password=PASSWORD, role=models.UserRole.parent)

    main.create_default_admin(db)

    db.refresh(squatter), db.refresh(legacy)
    assert squatter.role == models.UserRole.parent and squatter.username == "admin" and legacy.role == models.UserRole.parent
    admin = crud.get_user_by_email(db, "admin@example.com")
    assert admin.role == models.UserRole.admin and admin.username is None  # "admin" is taken by somebody else
    assert client.get("/api/me", headers=login(client, "admin@example.com", "long-pass-123")).json()["is_family_owner"] is False

    # Somebody else holds the admin address itself: nobody is promoted and nobody is created.
    db.delete(admin)
    db.commit()
    holder = crud.add_user(db, email="admin@example.com", username="holder", full_name="Holder", password=PASSWORD, role=models.UserRole.child, family_id=squatter.family_id)
    with caplog.at_level(logging.WARNING, logger="tasker"):
        main.create_default_admin(db)
    assert db.get(models.User, holder.id).role == models.UserRole.child and "not an admin" in caplog.text
    assert db.query(models.User).filter(models.User.role == models.UserRole.admin).count() == 0
