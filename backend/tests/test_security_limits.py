"""Limits on what a kid can pile up, cheap recurrences, shared task status, cache headers and the redemption lock."""

from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import event

from app import crud, models
from app.timeutil import utcnow
from conftest import engine


def money_request(client, family, child=0, amount=1, direction="claim"):
    return client.post("/api/child/money/transactions", json={"direction": direction, "amount": amount, "reason": "Help"}, headers=family["kid_h"][child])


# ---------------------------------------------------------------- S-13: a kid cannot flood the family


def test_a_kid_has_at_most_five_waiting_money_requests(client, family):
    for _ in range(5):
        assert money_request(client, family).status_code == 200

    refused = money_request(client, family)
    assert refused.status_code == 400 and refused.json()["detail"] == "You already have 5 waiting requests."
    assert money_request(client, family, child=1).status_code == 200  # the limit is per kid

    pending = client.get(f"/api/parent/children/{family['kids'][0]}/money", headers=family["parent_h"]).json()["transactions"]
    client.post(f"/api/parent/money/transactions/{pending[0]['id']}/decide", json={"approve": False}, headers=family["parent_h"])
    assert money_request(client, family).status_code == 200  # a decided request makes room


def test_a_kid_has_at_most_ten_waiting_mission_and_reward_ideas(client, family):
    for number in range(10):
        assert client.post("/api/child/suggestions", json={"title": f"Idea {number}"}, headers=family["kid_h"][0]).status_code == 200
        assert client.post("/api/child/reward-suggestions", json={"name": f"Reward {number}", "cost": 3}, headers=family["kid_h"][0]).status_code == 200

    for path, body in (("suggestions", {"title": "One more"}), ("reward-suggestions", {"name": "One more", "cost": 3})):
        refused = client.post(f"/api/child/{path}", json=body, headers=family["kid_h"][0])
        assert refused.status_code == 400 and refused.json()["detail"] == "You already have 10 waiting ideas."
        assert client.post(f"/api/child/{path}", json=body, headers=family["kid_h"][1]).status_code == 200

    mission = next(item for item in client.get("/api/parent/suggestions", headers=family["parent_h"]).json() if item["child_id"] == family["kids"][0])
    client.post(f"/api/parent/suggestions/{mission['id']}/decline", headers=family["parent_h"])
    assert client.post("/api/child/suggestions", json={"title": "One more"}, headers=family["kid_h"][0]).status_code == 200


def test_the_notification_list_returns_the_newest_200_unless_asked_for_fewer_or_up_to_500(client, db, family):
    db.add_all(models.Notification(recipient_id=family["parent"], kind="reply", title=f"n{number}", body="x") for number in range(250))
    db.commit()
    headers = family["parent_h"]

    newest = client.get("/api/me/notifications", headers=headers).json()
    assert len(newest) == 200 and newest[0]["title"] == "n249" and newest[-1]["title"] == "n50"
    assert [n["title"] for n in client.get("/api/me/notifications?limit=3", headers=headers).json()] == ["n249", "n248", "n247"]
    assert len(client.get("/api/me/notifications?limit=500", headers=headers).json()) == 250
    assert client.get("/api/me/notifications?limit=501", headers=headers).status_code == 422
    assert client.get("/api/me/notifications?limit=0", headers=headers).status_code == 422
    assert client.get("/api/me/notifications?archived=true&limit=5", headers=headers).json() == []


def test_the_money_lines_are_the_newest_200_but_the_balance_counts_every_line(client, db, family):
    ann = family["kids"][0]
    db.add_all(models.MoneyTransaction(child_id=ann, amount=100, reason=f"line {number}", status="confirmed") for number in range(210))
    db.add(models.MoneyTransaction(child_id=ann, amount=-50, reason="declined one", status="declined"))
    db.commit()

    for url, headers in ((f"/api/parent/children/{ann}/money", family["parent_h"]), ("/api/child/money", family["kid_h"][0])):
        view = client.get(url, headers=headers).json()
        assert len(view["transactions"]) == 200 and view["balance"] == 210
        assert len(client.get(f"{url}?limit=500", headers=headers).json()["transactions"]) == 211
        few = client.get(f"{url}?limit=2", headers=headers).json()
        assert [t["reason"] for t in few["transactions"]] == ["declined one", "line 209"] and few["balance"] == 210
        assert client.get(f"{url}?limit=501", headers=headers).status_code == 422
        assert client.get(f"{url}?limit=0", headers=headers).status_code == 422


def test_redemption_and_idea_lists_return_the_newest_200(client, db, family):
    ann = family["kids"][0]
    db.add_all(models.Redemption(reward_name=f"r{number}", child_id=ann, cost=0) for number in range(205))
    db.add_all(models.TaskSuggestion(family_id=family["family_id"], child_id=ann, title=f"t{number}") for number in range(205))
    db.add_all(models.RewardSuggestion(family_id=family["family_id"], child_id=ann, name=f"s{number}", cost=1) for number in range(205))
    db.commit()

    assert len(client.get("/api/child/redemptions", headers=family["kid_h"][0]).json()) == 200
    assert len(client.get("/api/parent/redemptions", headers=family["parent_h"]).json()) == 200
    assert len(client.get("/api/parent/suggestions", headers=family["parent_h"]).json()) == 200
    assert len(client.get("/api/parent/reward-suggestions", headers=family["parent_h"]).json()) == 200
    # The one-page summaries still count every waiting reward.
    assert len(client.get("/api/child/summary", headers=family["kid_h"][0]).json()["rewards"]["waiting"]) == 205


def test_a_user_sends_at_most_twenty_replies_an_hour(client, family):
    client.post("/api/child/suggestions", json={"title": "Wash the car"}, headers=family["kid_h"][0])
    note = next(n for n in client.get("/api/me/notifications", headers=family["parent_h"]).json() if n["kind"] == "mission_idea")

    for _ in range(20):
        assert client.post(f"/api/me/notifications/{note['id']}/reply", json={"message": "spam"}, headers=family["parent_h"]).status_code == 200
    blocked = client.post(f"/api/me/notifications/{note['id']}/reply", json={"message": "spam"}, headers=family["parent_h"])

    assert blocked.status_code == 429 and int(blocked.headers["Retry-After"]) > 0
    assert len(client.get("/api/me/notifications", headers=family["kid_h"][0]).json()) == 20  # nothing past the limit got through


# ---------------------------------------------------------------- S-11: recurrences are cheap


def make_recurring(client, family, start_date, recurrence="daily"):
    body = {"title": "Bed", "task_type": "recurring", "recurrence": recurrence, "assignee_ids": family["kids"][:1], "start_date": start_date}
    return client.post("/api/parent/tasks", json=body, headers=family["parent_h"])


def test_a_start_date_must_be_within_the_last_year_or_the_next_two(client, family):
    now = utcnow()
    for start in ("0001-01-01T00:00:00Z", (now - timedelta(days=400)).isoformat(), (now + timedelta(days=800)).isoformat()):
        assert make_recurring(client, family, start).status_code == 422, start
    for start in ((now - timedelta(days=300)).isoformat(), (now + timedelta(days=700)).isoformat(), now.isoformat()):
        assert make_recurring(client, family, start).status_code == 200, start

    task = client.get("/api/parent/tasks", headers=family["parent_h"]).json()[0]
    assert client.put(f"/api/parent/tasks/{task['id']}", json={"start_date": "0001-01-01T00:00:00Z"}, headers=family["parent_h"]).status_code == 422
    assert client.put(f"/api/parent/tasks/{task['id']}", json={"start_date": None}, headers=family["parent_h"]).status_code == 200


def walked(start, recurrence, until):
    """The dates the way they were once worked out: one step at a time from the start."""
    dates, step = [], 0
    while (current := crud._schedule(start, recurrence, step)) <= until:
        dates.append(current)
        step += 1
    return dates[-crud.MAX_OCCURRENCES:]


STARTS = [
    datetime(2024, 1, 31, 10, 30, tzinfo=timezone.utc),
    datetime(2024, 2, 29, 0, 0, tzinfo=timezone.utc),
    datetime(2023, 12, 31, 23, 59, tzinfo=timezone.utc),
    datetime(2020, 3, 15, 0, 0, tzinfo=timezone.utc),
    datetime(2025, 11, 30, 8, 0, tzinfo=timezone.utc),
]


@pytest.mark.parametrize("recurrence", ["daily", "weekly", "monthly", "yearly"])
def test_the_counted_dates_are_the_dates_that_walking_would_give(recurrence):
    for start in STARTS:
        for days in [-40, -1, 0, 1, 6, 7, 8, 27, 28, 29, 30, 31, 32, 58, 59, 60, 364, 365, 366, 367, 400, 800, 3000, 9999]:
            for extra in (timedelta(), timedelta(hours=-1), timedelta(hours=1), timedelta(minutes=-1)):
                until = start + timedelta(days=days) + extra
                assert crud.recurrence_dates(start, recurrence, until) == walked(start, recurrence, until), (recurrence, start, until)


def test_a_very_old_start_costs_about_a_hundred_steps_not_thousands(monkeypatch):
    calls = []
    real = crud._schedule
    monkeypatch.setattr(crud, "_schedule", lambda *args: calls.append(args) or real(*args))
    start = datetime(1, 1, 1, tzinfo=timezone.utc)  # the attack: a start date in the year 1 used to mean 740,000 steps per list

    for recurrence in ("daily", "weekly", "monthly", "yearly"):
        calls.clear()
        dates = crud.recurrence_dates(start, recurrence, utcnow())
        assert len(calls) <= crud.MAX_OCCURRENCES + 2 and len(dates) == min(crud.MAX_OCCURRENCES, len(dates)) and dates == sorted(dates)
    assert crud.recurrence_dates(start, "daily", utcnow())[-1].date() == utcnow().date()


# ---------------------------------------------------------------- S-24: a kid cannot change the status for everybody


def set_status(client, headers, task_id, status):
    return client.post(f"/api/tasks/{task_id}/status", json={"status": status}, headers=headers)


def test_a_kid_can_only_start_a_task_that_has_not_been_started(client, family):
    task = client.post("/api/parent/tasks", json={"title": "Dishes", "assignee_ids": family["kids"][:2]}, headers=family["parent_h"]).json()
    ann_h, ben_h = family["kid_h"][0], family["kid_h"][1]

    assert set_status(client, ben_h, task["id"], "failed").status_code == 403  # the attack: fail a sibling's task
    assert set_status(client, ben_h, task["id"], "pending").status_code == 403
    assert set_status(client, ann_h, task["id"], "in_progress").status_code == 200
    status = lambda: client.get("/api/parent/tasks", headers=family["parent_h"]).json()[0]["status"]  # noqa: E731
    assert status() == "in_progress"

    for wanted in ("pending", "failed", "in_progress"):
        refused = set_status(client, ben_h, task["id"], wanted)
        assert refused.status_code == 403 and refused.json()["detail"] == "Only a parent can change the status of this task."
    assert status() == "in_progress"

    client.post(f"/api/child/tasks/{task['id']}/complete", headers=ann_h)
    client.post(f"/api/child/tasks/{task['id']}/complete", headers=ben_h)
    assert status() == "completed"
    for wanted in ("pending", "failed", "in_progress"):
        assert set_status(client, ann_h, task["id"], wanted).status_code == 403
    assert status() == "completed"
    assert set_status(client, ann_h, task["id"], "completed").status_code == 400  # finishing has its own action

    assert set_status(client, family["parent_h"], task["id"], "failed").status_code == 200  # parents are unaffected
    assert status() == "failed"
    assert set_status(client, ben_h, task["id"], "in_progress").status_code == 403


# ---------------------------------------------------------------- S-25: nothing private is cached


def test_answers_with_private_data_are_never_stored_by_caches(client, family):
    reading = client.get("/api/parent/rewards", headers=family["parent_h"])
    assert reading.headers["Cache-Control"] == "private, no-store" and "Authorization" in reading.headers["Vary"]
    assert reading.headers["ETag"]
    # The same on writes, on refusals and on the sign-in answer that carries the token.
    created = client.post("/api/parent/rewards", json={"name": "Pizza", "cost": 3}, headers=family["parent_h"])
    unauthorised = client.get("/api/me")
    login_answer = client.post("/api/token", data={"username": "parent", "password": "correct-horse"})
    for response in (created, unauthorised, login_answer, client.get("/api/me", headers={**family["parent_h"], "If-None-Match": client.get("/api/me", headers=family["parent_h"]).headers["ETag"]})):
        assert response.headers["Cache-Control"] == "private, no-store" and "Authorization" in response.headers["Vary"]
    cors = client.get("/api/me", headers={**family["parent_h"], "Origin": "http://localhost:5173"})
    assert "Origin" in cors.headers["Vary"] and "Authorization" in cors.headers["Vary"]


def test_public_answers_keep_their_headers(client):
    health = client.get("/api/health")
    assert health.headers["Cache-Control"] == "no-cache" and "authorization" not in health.headers.get("Vary", "").lower()


# ---------------------------------------------------------------- redemption race


def test_the_redeem_path_locks_the_kids_row_before_it_checks_the_balance(client, family, monkeypatch):
    task = client.post("/api/parent/tasks", json={"title": "Dishes", "assignee_ids": family["kids"][:1], "stars": 3}, headers=family["parent_h"]).json()
    client.post(f"/api/child/tasks/{task['id']}/complete", headers=family["kid_h"][0])
    reward = client.post("/api/parent/rewards", json={"name": "Pizza night", "cost": 3}, headers=family["parent_h"]).json()
    order, statements = [], []
    real_lock, real_stats = crud.lock_user, crud.get_child_stats
    monkeypatch.setattr(crud, "lock_user", lambda db, user_id: order.append(("lock", user_id)) or real_lock(db, user_id))
    monkeypatch.setattr(crud, "get_child_stats", lambda db, child_id: order.append(("balance", child_id)) or real_stats(db, child_id))
    listener = lambda conn, cursor, statement, *args: statements.append(statement)  # noqa: E731
    event.listen(engine, "before_cursor_execute", listener)
    try:
        first = client.post(f"/api/child/rewards/{reward['id']}/redeem", headers=family["kid_h"][0])
        second = client.post(f"/api/child/rewards/{reward['id']}/redeem", headers=family["kid_h"][0])
    finally:
        event.remove(engine, "before_cursor_execute", listener)

    kid = family["kids"][0]
    assert (first.status_code, second.status_code) == (200, 400)  # the second one sees the spent balance
    assert order == [("lock", kid), ("balance", kid), ("lock", kid), ("balance", kid)]
    if engine.dialect.name == "postgresql":  # pragma: no cover - SQLite has no row locks, so the lock is a no-op there
        assert any("FOR UPDATE" in statement for statement in statements)
