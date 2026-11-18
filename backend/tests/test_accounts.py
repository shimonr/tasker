from datetime import timedelta

from app import mailer, models
from app.timeutil import utcnow
from conftest import PASSWORD, login, make_user


def create_kid_without_email(client, family, full_name="Dan", username="dan"):
    response = client.post(
        "/api/parent/children",
        json={"full_name": full_name, "username": username, "password": "kid-pass-1"},
        headers=family["parent_h"],
    )
    assert response.status_code == 200, response.text
    return response.json()


def invite_code(client, family):
    return client.post("/api/family/invite-code", headers=family["parent_h"]).json()["invite_code"]


def email_sends(sent_emails):
    return [name for name, _ in sent_emails]


def test_a_kid_can_be_added_without_an_email_and_the_welcome_goes_to_the_parent(client, family, sent_emails):
    kid = create_kid_without_email(client, family)

    assert kid["email"] is None
    assert kid["email_verified"] is True
    assert ("send_welcome", ("parent@example.com", "Dan", "child")) in sent_emails
    assert login(client, "dan", "kid-pass-1")


def test_kids_without_an_email_get_no_mission_emails_but_kids_with_one_do(client, family, sent_emails):
    kid = create_kid_without_email(client, family)
    sent_emails.clear()

    client.post("/api/parent/tasks", json={"title": "Bins", "task_type": "adhoc", "assignee_ids": [kid["id"]]}, headers=family["parent_h"])
    assert email_sends(sent_emails) == []

    client.post("/api/parent/tasks", json={"title": "Bins", "task_type": "adhoc", "assignee_ids": [family["kids"][0]]}, headers=family["parent_h"])
    assert email_sends(sent_emails) == ["send_task_assigned"]


def test_reminders_for_a_kid_without_an_email_skip_the_mailer_and_count_once(client, family, monkeypatch):
    kid = create_kid_without_email(client, family)
    emails = []
    monkeypatch.setattr(mailer, "send_reminder", lambda *args: emails.append(args) or True)
    monkeypatch.setenv("REMINDER_TOKEN", "cron-secret")
    soon = (utcnow() + timedelta(hours=3)).isoformat()
    client.post("/api/parent/tasks", json={"title": "Bins", "task_type": "adhoc", "assignee_ids": [kid["id"]], "due_date": soon}, headers=family["parent_h"])

    def run():
        return client.post("/api/internal/reminders", headers={"X-Reminder-Token": "cron-secret"}).json()

    assert run() == {"message": "Sent 1 reminders"}
    assert emails == []
    assert run() == {"message": "Sent 0 reminders"}


def test_parents_must_have_an_email_to_join_and_kids_do_not(client, family, sent_emails):
    code = invite_code(client, family)
    no_email_parent = {"invite_code": code, "role": "parent", "full_name": "Gus", "username": "gus", "password": PASSWORD}
    assert client.post("/api/auth/join", json=no_email_parent).status_code == 422

    kid = {"invite_code": code, "role": "child", "full_name": "Eve", "username": "eve", "password": "kid-pass-1", "avatar": "🦄"}
    response = client.post("/api/auth/join", json=kid)
    assert response.json() == {"message": "Your account is ready. Sign in with your username."}
    assert login(client, "eve", "kid-pass-1")
    assert "send_verification" not in email_sends(sent_emails)


def test_a_kid_who_joins_with_an_email_still_verifies_it(client, family, sent_emails):
    body = {"invite_code": invite_code(client, family), "role": "child", "full_name": "Fay", "email": "fay@example.com", "username": "fay", "password": "kid-pass-1"}
    assert client.post("/api/auth/join", json=body).status_code == 200

    assert "send_verification" in email_sends(sent_emails)
    assert client.post("/api/token", data={"username": "fay", "password": "kid-pass-1"}).status_code == 403


def test_signup_and_join_keep_the_chosen_icon(client, family, db):
    signup = client.post(
        "/api/auth/signup",
        json={"family_name": "Rivera", "full_name": "Maria", "email": "maria@example.com", "username": "maria", "password": PASSWORD, "avatar": "🦊"},
    )
    assert signup.status_code == 200, signup.text
    join = {"invite_code": invite_code(client, family), "role": "child", "full_name": "Gil", "username": "gil", "password": "kid-pass-1", "avatar": "🐙"}
    assert client.post("/api/auth/join", json=join).status_code == 200

    assert db.query(models.User).filter_by(username="maria").one().avatar == "🦊"
    assert db.query(models.User).filter_by(username="gil").one().avatar == "🐙"


def test_admin_creates_kids_without_email_but_parents_need_one(client, family, db):
    make_user(db, "boss", models.UserRole.admin)
    admin_h = login(client, "boss")

    kid = client.post("/api/admin/users", json={"full_name": "Hal", "username": "hal", "password": "kid-pass-1", "role": "child", "family_id": family["family_id"], "avatar": "🐸"}, headers=admin_h)
    assert kid.status_code == 200, kid.text
    assert kid.json()["email"] is None and kid.json()["avatar"] == "🐸"

    parent = client.post("/api/admin/users", json={"full_name": "Ida", "username": "ida", "password": PASSWORD, "role": "parent"}, headers=admin_h)
    assert parent.status_code == 422


def test_admin_user_list_shows_who_has_verified_their_email(client, family, db):
    make_user(db, "boss", models.UserRole.admin)
    admin_h = login(client, "boss")
    unverified = make_user(db, "newbie", models.UserRole.parent)
    unverified.email_verified = False
    db.commit()

    users = {u["username"]: u for u in client.get("/api/admin/users", headers=admin_h).json()}
    assert users["newbie"]["email_verified"] is False
    assert users["ann"]["email_verified"] is True


def test_unverified_signups_are_removed_after_a_week(client, db, monkeypatch):
    monkeypatch.setenv("REMINDER_TOKEN", "cron-secret")
    make_user(db, "old", models.UserRole.parent)
    stale = make_user(db, "stale", models.UserRole.parent)
    fresh = make_user(db, "fresh", models.UserRole.parent)
    stale.email_verified = fresh.email_verified = False
    stale.created_at = utcnow() - timedelta(days=8)
    fresh.created_at = utcnow() - timedelta(days=6)
    db.commit()

    client.post("/api/internal/reminders", headers={"X-Reminder-Token": "cron-secret"})

    assert {u.username for u in db.query(models.User).all()} == {"old", "fresh"}
