from app import models
from app.timeutil import utcnow
from conftest import login, make_user

ALL_ON = {"mission_done": True, "approval_requests": True, "reward_requests": True, "announcements": True, "allowance": True}


def set_email(client, headers, **changes):
    settings = {**ALL_ON, **changes}
    response = client.put("/api/me/notification-settings", json={"email": settings}, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def add_dad(client, db, family):
    make_user(db, "dad", models.UserRole.parent, full_name="Dad", family_id=family["family_id"])
    return login(client, "dad")


def give_stars(db, child_id, count):
    for _ in range(count):
        db.add(models.CompletionEvent(child_id=child_id, task_title="chore", stars=1, completed_at=utcnow()))
    db.commit()


def test_every_email_is_on_by_default_and_the_settings_can_be_saved(client, family):
    headers = family["parent_h"]
    assert client.get("/api/me/notification-settings", headers=headers).json() == {"email": ALL_ON}

    saved = set_email(client, headers, mission_done=False, allowance=False)

    assert saved == {"email": {**ALL_ON, "mission_done": False, "allowance": False}}
    assert client.get("/api/me/notification-settings", headers=headers).json() == saved
    assert client.get("/api/me/notification-settings", headers=family["parent_h"]).json()["email"]["mission_done"] is False


def test_settings_need_every_field(client, family):
    response = client.put("/api/me/notification-settings", json={"email": {"mission_done": False}}, headers=family["parent_h"])
    assert response.status_code == 422


def test_the_settings_belong_to_each_person(client, db, family):
    dad = add_dad(client, db, family)
    set_email(client, family["parent_h"], announcements=False)

    assert client.get("/api/me/notification-settings", headers=dad).json()["email"]["announcements"] is True
    assert client.get("/api/me/notification-settings", headers=family["kid_h"][0]).json()["email"] == ALL_ON


def test_a_parent_who_turned_off_mission_emails_gets_none_and_the_others_get_theirs(client, db, family, sent_emails):
    dad = add_dad(client, db, family)
    set_email(client, dad, mission_done=False)
    task = client.post("/api/parent/tasks", json={"title": "Chore", "assignee_ids": family["kids"][:1]}, headers=family["parent_h"]).json()
    sent_emails.clear()

    client.post(f"/api/child/tasks/{task['id']}/complete", headers=family["kid_h"][0])

    assert sent_emails == [("send_task_completed", ("parent@example.com", "Mom", "Chore", "Ann"))]
    assert [n["kind"] for n in client.get("/api/me/notifications", headers=dad).json()] == ["mission_done"]  # the inbox is not affected


def test_approval_request_emails_follow_each_parents_setting(client, db, family, sent_emails):
    dad = add_dad(client, db, family)
    set_email(client, family["parent_h"], approval_requests=False)
    task = client.post("/api/parent/tasks", json={"title": "Dishes", "requires_approval": True, "assignee_ids": family["kids"][:1]}, headers=family["parent_h"]).json()
    sent_emails.clear()

    client.post(f"/api/child/tasks/{task['id']}/complete", headers=family["kid_h"][0])

    assert sent_emails == [("send_approval_request", ("dad@example.com", "Dad", "Ann", "Dishes"))]
    assert [n["kind"] for n in client.get("/api/me/notifications", headers=family["parent_h"]).json()] == ["approval_request"]
    assert client.get("/api/me/notifications", headers=dad).json()[0]["kind"] == "approval_request"


def test_reward_request_emails_follow_each_parents_setting(client, db, family, sent_emails):
    dad = add_dad(client, db, family)
    set_email(client, dad, reward_requests=False)
    give_stars(db, family["kids"][0], 5)
    reward = client.post("/api/parent/rewards", json={"name": "Movie", "cost": 2}, headers=family["parent_h"]).json()
    sent_emails.clear()

    response = client.post(f"/api/child/rewards/{reward['id']}/redeem", headers=family["kid_h"][0])

    assert response.status_code == 200
    assert sent_emails == [("send_reward_request", ("parent@example.com", "Mom", "Ann", "Movie"))]
    assert client.get("/api/me/notifications", headers=dad).json()[0]["kind"] == "reward_request"


def test_announcement_emails_follow_each_parents_setting(client, db, family, sent_emails):
    dad = add_dad(client, db, family)
    set_email(client, dad, announcements=False)
    sent_emails.clear()

    client.post("/api/parent/announcements", json={"title": "Hi", "message": "Hello all", "audience": "all_parents"}, headers=family["parent_h"])

    assert [args[0] for name, args in sent_emails] == ["parent@example.com"]
    assert client.get("/api/me/notifications", headers=dad).json()[0]["kind"] == "announcement"


def test_verification_emails_are_not_gated_by_the_settings(client, family, monkeypatch):
    # Account emails keep their own rules; the settings only cover the notification emails.
    from app import main

    calls = []
    monkeypatch.setattr(main.mailer, "send_verification", lambda *args: calls.append("verify") or True)
    set_email(client, family["parent_h"], mission_done=False, approval_requests=False, reward_requests=False, announcements=False, allowance=False)
    client.post("/api/parent/parents", json={"full_name": "Lee", "email": "lee@example.com", "password": "long-enough-1"}, headers=family["parent_h"])
    assert calls == ["verify"]
