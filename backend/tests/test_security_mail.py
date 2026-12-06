"""Mail abuse: nothing but confirmation links goes to an address nobody has confirmed, and those are capped."""

import logging

import pytest
from fastapi.testclient import TestClient

from app import auth, crud, main, mailer, models
from conftest import PASSWORD, login, make_user
from test_email_verification import verify


def names(sent_emails):
    return [name for name, _ in sent_emails]


def recipients(sent_emails, kind=None):
    return [args[0] for name, args in sent_emails if kind in (None, name)]


def add_parent(client, headers, name="dad"):
    body = {"full_name": name.title(), "email": f"{name}@example.com", "username": name, "password": PASSWORD}
    return client.post("/api/parent/parents", json=body, headers=headers)


def unverified_parent(db, family, name="dad"):
    user = make_user(db, name, models.UserRole.parent, family_id=family["family_id"])
    crud.mark_unverified(user)
    db.commit()
    return user


# ---------------------------------------------------------------- notification mail only to confirmed addresses


def test_an_announcement_is_never_mailed_to_an_unconfirmed_address(client, db, family, sent_emails):
    unverified_parent(db, family)  # the attack: add a parent with somebody else's address, then send them free text
    make_user(db, "eve", models.UserRole.parent, family_id=family["family_id"])
    body = {"title": "Click here", "message": "http://evil.example", "audience": "all_parents"}

    response = client.post("/api/parent/announcements", json=body, headers=family["parent_h"])

    assert response.status_code == 200 and response.json()["recipient_count"] == 3
    assert sorted(recipients(sent_emails, "send_announcement")) == ["eve@example.com", "parent@example.com"]
    assert db.query(models.Notification).filter(models.Notification.kind == "announcement").count() == 3  # the inbox still gets it


def test_mission_mails_skip_a_kid_and_parents_with_unconfirmed_addresses(client, db, family, sent_emails):
    ann = db.get(models.User, family["kids"][0])
    crud.mark_unverified(ann)
    unverified_parent(db, family)
    db.commit()
    parent_h, ann_h = family["parent_h"], family["kid_h"][0]

    client.post("/api/parent/tasks", json={"title": "Bins", "assignee_ids": [ann.id, family["kids"][1]]}, headers=parent_h)
    assert recipients(sent_emails, "send_task_assigned") == ["ben@example.com"]  # not ann's unconfirmed address

    plain = client.post("/api/parent/tasks", json={"title": "Dishes", "assignee_ids": [ann.id]}, headers=parent_h).json()
    checked = client.post("/api/parent/tasks", json={"title": "Vacuum", "assignee_ids": [ann.id], "requires_approval": True, "priority": "Low"}, headers=parent_h).json()
    client.post(f"/api/parent/children/{ann.id}/allowance", json={}, headers=parent_h)
    client.put(f"/api/parent/children/{ann.id}/allowance", json={"target": 1, "period": "week"}, headers=parent_h)
    client.post(f"/api/child/tasks/{plain['id']}/complete", headers=ann_h)
    client.post(f"/api/child/tasks/{checked['id']}/complete", headers=ann_h)
    reward = client.post("/api/parent/rewards", json={"name": "Pizza night", "cost": 1}, headers=parent_h).json()
    client.post(f"/api/child/rewards/{reward['id']}/redeem", headers=ann_h)

    kinds = names(sent_emails)
    assert {"send_task_completed", "send_approval_request", "send_reward_request", "send_allowance_earned"} <= set(kinds)
    assert "dad@example.com" not in recipients(sent_emails) and "ann@example.com" not in recipients(sent_emails)
    assert set(recipients(sent_emails)) == {"parent@example.com", "ben@example.com"}


def test_reminders_are_not_mailed_to_unconfirmed_kids_but_still_count_as_pushed(client, db, family, monkeypatch):
    ann = db.get(models.User, family["kids"][0])
    crud.mark_unverified(ann)
    db.commit()
    mails = []
    monkeypatch.setattr(mailer, "send_reminder", lambda *args: mails.append(args) or True)
    monkeypatch.setenv("REMINDER_TOKEN", "cron-secret")
    from datetime import timedelta
    from app.timeutil import utcnow

    soon = (utcnow() + timedelta(hours=3)).isoformat()
    client.post("/api/parent/tasks", json={"title": "Bins", "assignee_ids": [ann.id], "due_date": soon}, headers=family["parent_h"])

    assert client.post("/api/internal/reminders", headers={"X-Reminder-Token": "cron-secret"}).json() == {"message": "Sent 1 reminders"}
    assert mails == []


def test_a_kid_added_with_an_email_gets_a_confirmation_link_first_and_the_welcome_and_missions_after(client, family, sent_emails):
    created = client.post("/api/parent/children", json={"full_name": "Dana", "email": "dana@example.com", "password": "long-enough"}, headers=family["parent_h"])
    assert created.json()["email_verified"] is False
    dana = created.json()["id"]
    assert names(sent_emails) == ["send_verification"]  # no welcome yet

    client.post("/api/parent/tasks", json={"title": "Bins", "assignee_ids": [dana]}, headers=family["parent_h"])
    assert "send_task_assigned" not in names(sent_emails)

    token = next(args[2] for name, args in sent_emails if name == "send_verification")
    assert verify(client, token).status_code == 200
    assert sent_emails[-1] == ("send_welcome", ("dana@example.com", "Dana", "child"))
    client.post("/api/parent/tasks", json={"title": "Dishes", "assignee_ids": [dana]}, headers=family["parent_h"])
    assert recipients(sent_emails, "send_task_assigned") == ["dana@example.com"]


def test_the_welcome_for_a_kid_without_an_email_goes_to_the_parent_only_when_that_address_is_confirmed(client, db, family, sent_emails):
    crud.mark_unverified(db.get(models.User, family["parent"]))
    db.commit()

    client.post("/api/parent/children", json={"full_name": "Dan", "username": "dan", "password": "long-enough"}, headers=family["parent_h"])

    assert sent_emails == []


# ---------------------------------------------------------------- a kid cannot give themselves an email


def test_a_kid_cannot_change_their_own_email_but_a_parent_can(client, db, family, sent_emails):
    ann_h, ann = family["kid_h"][0], family["kids"][0]
    for email in ("victim@example.com", "VICTIM@Example.com"):
        refused = client.put("/api/me/profile", json={"email": email, "full_name": "Hacked"}, headers=ann_h)
        assert refused.status_code == 403 and refused.json()["detail"] == "Ask a parent to change your email."
    assert db.get(models.User, ann).email == "ann@example.com" and db.get(models.User, ann).full_name == "Ann"
    assert sent_emails == []

    # Saving the same email, no email or other details still works.
    assert client.put("/api/me/profile", json={"email": "ANN@example.com", "avatar": "🦄"}, headers=ann_h).json()["avatar"] == "🦄"
    assert client.put("/api/me/profile", json={"full_name": "Annie"}, headers=ann_h).status_code == 200
    # A kid with no email cannot add one either.
    db.get(models.User, family["kids"][1]).email = None
    db.commit()
    assert client.put("/api/me/profile", json={"email": "new@example.com"}, headers=family["kid_h"][1]).status_code == 403

    changed = client.put(f"/api/parent/members/{ann}", json={"email": "annie@example.com"}, headers=family["parent_h"])
    assert changed.status_code == 200 and changed.json()["email_verified"] is False
    assert recipients(sent_emails) == ["annie@example.com"] and names(sent_emails) == ["send_verification"]


def test_an_admin_can_change_their_own_email_without_confirming_it(client, db, sent_emails):
    make_user(db, "boss", models.UserRole.admin)
    response = client.put("/api/me/profile", json={"email": "boss2@example.com"}, headers=login(client, "boss"))
    assert response.json()["email_verified"] is True and sent_emails == []


# ---------------------------------------------------------------- confirmation mail is capped


def test_a_family_can_send_ten_confirmation_mails_an_hour_and_the_eleventh_is_refused(client, db, family, sent_emails):
    for number in range(10):
        assert client.post("/api/parent/parents", json={"full_name": "P", "email": f"p{number}@example.com", "password": PASSWORD}, headers=family["parent_h"]).status_code == 200
    users_before = db.query(models.User).count()

    refused = client.post("/api/parent/parents", json={"full_name": "P", "email": "p10@example.com", "password": PASSWORD}, headers=family["parent_h"])
    assert refused.status_code == 429 and "Too many confirmation emails" in refused.json()["detail"]
    kid = client.post("/api/parent/children", json={"full_name": "K", "email": "k@example.com", "password": PASSWORD}, headers=family["parent_h"])
    assert kid.status_code == 429
    assert client.put(f"/api/parent/members/{family['kids'][0]}", json={"email": "ann2@example.com"}, headers=family["parent_h"]).status_code == 429
    assert db.query(models.User).count() == users_before and len(sent_emails) == 10
    # Kids without an email send no confirmation mail, so they are not held back.
    assert client.post("/api/parent/children", json={"full_name": "K", "username": "kiddo", "password": PASSWORD}, headers=family["parent_h"]).status_code == 200
    # Another family has its own allowance.
    make_user(db, "lee", models.UserRole.parent)
    assert add_parent(client, login(client, "lee")).status_code == 200


def test_one_address_gets_three_confirmation_mails_an_hour_whoever_asks(client, family, sent_emails):
    owner_h = family["parent_h"]
    flips = []
    for number in range(8):  # the attack: flip the address back and forth to make the app mail the victim again and again
        email = "victim@example.com" if number % 2 == 0 else f"mine{number}@example.com"
        flips.append(client.put("/api/me/profile", json={"email": email}, headers=owner_h).status_code)

    assert flips == [200, 200, 200, 200, 200, 200, 429, 200]
    assert recipients(sent_emails).count("victim@example.com") == 3


def test_signup_and_join_are_held_back_by_the_same_caps(client, family, sent_emails):
    auth.recipient_mail_limiter.hit("victim@example.com"), auth.recipient_mail_limiter.hit("victim@example.com"), auth.recipient_mail_limiter.hit("victim@example.com")
    signup = client.post("/api/auth/signup", json={"family_name": "F", "full_name": "M", "email": "VICTIM@example.com", "password": "long-enough"})
    code = client.get("/api/family", headers=family["parent_h"]).json()["invite_code"]
    join = client.post("/api/auth/join", json={"invite_code": code, "role": "child", "full_name": "K", "email": "victim@example.com", "password": "long-enough"})

    assert (signup.status_code, join.status_code) == (429, 429) and sent_emails == []
    for _ in range(10):
        auth.family_mail_limiter.hit(str(family["family_id"]))
    other = client.post("/api/auth/join", json={"invite_code": code, "role": "child", "full_name": "K", "email": "other@example.com", "password": "long-enough"})
    assert other.status_code == 429


def test_resend_stays_silent_when_the_caps_are_reached(client, db, family, sent_emails):
    add_parent(client, family["parent_h"])
    sent_emails.clear()
    for _ in range(10):
        auth.family_mail_limiter.hit(str(family["family_id"]))

    response = client.post("/api/auth/resend-verification", json={"email": "dad@example.com"})

    assert response.status_code == 200 and sent_emails == []


def test_an_account_without_a_family_can_still_ask_for_a_new_link(client, db, sent_emails):
    boss = make_user(db, "boss", models.UserRole.admin)
    crud.mark_unverified(boss)
    db.commit()

    client.post("/api/auth/resend-verification", json={"email": "boss@example.com"})

    assert recipients(sent_emails) == ["boss@example.com"]


# ---------------------------------------------------------------- joining


def test_joining_is_limited_to_ten_attempts_an_hour_per_client_address(client, family):
    code = client.get("/api/family", headers=family["parent_h"]).json()["invite_code"]
    for number in range(10):  # guesses of the code count too
        assert client.post("/api/auth/join", json={"invite_code": f"guess{number}", "role": "child", "full_name": "K", "password": "long-enough"}).status_code == 400

    blocked = client.post("/api/auth/join", json={"invite_code": code, "role": "child", "full_name": "K", "password": "long-enough"})

    assert blocked.status_code == 429 and int(blocked.headers["Retry-After"]) > 0
    behind_proxy = TestClient(main.app, client=("10.1.2.3", 4000))  # the proxy tells who is really asking
    ok = behind_proxy.post("/api/auth/join", json={"invite_code": code, "role": "child", "full_name": "K", "password": "long-enough"}, headers={"X-Real-IP": "198.51.100.9"})
    assert ok.status_code == 200
    spoofed = TestClient(main.app, client=("8.8.8.8", 4000))  # a stranger cannot pick a fresh address with a header
    for number in range(10):
        spoofed.post("/api/auth/join", json={"invite_code": "x", "role": "child", "full_name": "K", "password": "long-enough"}, headers={"X-Real-IP": f"198.51.100.{number}"})
    assert spoofed.post("/api/auth/join", json={"invite_code": code, "role": "child", "full_name": "K", "password": "long-enough"}, headers={"X-Real-IP": "198.51.100.77"}).status_code == 429


# ---------------------------------------------------------------- S-19: one bad title cannot break a mail run


class ExplodingSMTP:
    def __init__(self, *args, **kwargs):
        raise RuntimeError("secret recipient@example.com and subject text")


def test_line_breaks_in_a_subject_cannot_break_the_smtp_path(monkeypatch):
    from test_infra import FakeSMTP

    FakeSMTP.instances, FakeSMTP.fail_login = [], False
    monkeypatch.setattr(mailer.smtplib, "SMTP", FakeSMTP)
    monkeypatch.setenv("BREVO_API_KEY", "xsmtpsib-secret")
    monkeypatch.setenv("EMAIL_SENDER_ADDRESS", "hello@family.example")

    assert mailer.send_task_assigned("kid@example.com", "Kid\r\nBcc: evil@example.com", "Dishes\nBcc: evil@example.com\r\n  now", "Mom") is True

    [message] = FakeSMTP.instances[0].sent
    assert message["Subject"] == "New task: Dishes Bcc: evil@example.com now 🎯"
    assert message["Bcc"] is None and "\n" not in str(message["Subject"])


def test_line_breaks_are_collapsed_in_the_rest_api_mail_too(monkeypatch):
    from test_infra import FakeResponse

    calls = []
    monkeypatch.setattr(mailer.httpx, "post", lambda url, json, headers, timeout: calls.append(json) or FakeResponse(201))
    monkeypatch.setenv("BREVO_API_KEY", "xkeysib-key")
    monkeypatch.setenv("EMAIL_SENDER_ADDRESS", "hello@family.example")
    monkeypatch.setenv("EMAIL_OVERRIDE_RECIPIENT", "qa@family.example")

    mailer.send_announcement("kid@example.com", "Ann\nSmith", "Mom", "Big\n\nnews", "line one\nline two")

    assert calls[0]["subject"] == "[for kid@example.com] Big news 📣" and calls[0]["to"][0]["name"] == "Ann Smith"
    assert "line one\nline two" in calls[0]["textContent"]  # the body keeps its paragraphs


def test_any_failure_sending_is_logged_by_kind_only_and_returns_false(monkeypatch, caplog):
    monkeypatch.setattr(mailer.smtplib, "SMTP", ExplodingSMTP)
    monkeypatch.setenv("BREVO_API_KEY", "xsmtpsib-secret")
    monkeypatch.setenv("EMAIL_SENDER_ADDRESS", "hello@family.example")

    with caplog.at_level(logging.ERROR, logger="tasker.mailer"):
        assert mailer.send_task_completed("mom@example.com", "Mom", "Secret title", "Kid") is False

    assert "RuntimeError" in caplog.text and "task-completed" in caplog.text
    assert "mom@example.com" not in caplog.text and "Secret title" not in caplog.text and "recipient@example.com" not in caplog.text


def test_the_skipped_mail_line_names_the_kind_but_no_address_or_subject(monkeypatch, caplog):
    with caplog.at_level(logging.WARNING, logger="tasker.mailer"):
        assert mailer.send_task_assigned("kid@example.com", "Kid", "Secret title", "Mom") is False

    assert "task-assigned" in caplog.text and "kid@example.com" not in caplog.text and "Secret title" not in caplog.text


def test_one_failing_reminder_does_not_stop_the_run_for_everybody_else(client, family, monkeypatch, caplog):
    from datetime import timedelta
    from app.timeutil import utcnow

    mails = []

    def send_reminder(email, name, title):
        if title == "Bad":
            raise ValueError("header injection\nin the subject")
        mails.append(title)
        return True

    monkeypatch.setattr(mailer, "send_reminder", send_reminder)
    monkeypatch.setenv("REMINDER_TOKEN", "cron-secret")
    soon = (utcnow() + timedelta(hours=3)).isoformat()
    for title in ("Bad", "Good", "Fine"):
        client.post("/api/parent/tasks", json={"title": title, "assignee_ids": family["kids"][:1], "due_date": soon}, headers=family["parent_h"])

    with caplog.at_level(logging.ERROR, logger="tasker"):
        response = client.post("/api/internal/reminders", headers={"X-Reminder-Token": "cron-secret"})

    assert response.status_code == 200 and response.json() == {"message": "Sent 2 reminders"}
    assert sorted(mails) == ["Fine", "Good"] and "ValueError" in caplog.text and "header injection" not in caplog.text


def test_line_breaks_in_a_mission_title_are_collapsed_to_one_space(client, family):
    created = client.post("/api/parent/tasks", json={"title": "Wash\nthe\r\n  car\tnow", "assignee_ids": family["kids"][:1]}, headers=family["parent_h"])
    assert created.status_code == 200 and created.json()["title"] == "Wash the car now"
    updated = client.put(f"/api/parent/tasks/{created.json()['id']}", json={"title": "Dry\nthe car"}, headers=family["parent_h"])
    assert updated.json()["title"] == "Dry the car"
    assert client.put(f"/api/parent/tasks/{created.json()['id']}", json={"description": "kept"}, headers=family["parent_h"]).json()["title"] == "Dry the car"
    assert client.post("/api/parent/tasks", json={"title": " \n ", "assignee_ids": family["kids"][:1]}, headers=family["parent_h"]).status_code == 422


# ---------------------------------------------------------------- S-22: the cron token


def test_a_non_ascii_cron_token_is_a_404_not_a_server_error(client, monkeypatch):
    monkeypatch.setenv("REMINDER_TOKEN", "cron-secret")

    assert client.post("/api/internal/reminders", headers={"X-Reminder-Token": "t\xf6k\xe9n".encode("latin-1")}).status_code == 404
    assert client.post("/api/internal/reminders", headers={"X-Reminder-Token": "cron-secret"}).status_code == 200
    monkeypatch.setenv("REMINDER_TOKEN", "t\u00f6ken")  # a configured token with non-ASCII characters works as well
    assert client.post("/api/internal/reminders", headers={"X-Reminder-Token": "t\u00f6ken".encode("utf-8")}).status_code == 404
