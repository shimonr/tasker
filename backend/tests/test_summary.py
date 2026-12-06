from datetime import date, datetime, time, timedelta, timezone

import pytest

from app import crud, models
from app.timeutil import utcnow
from conftest import login, make_user

ZERO_COUNTS = {"todo": 0, "working": 0, "waiting": 0, "done": 0, "overdue": 0, "due_today": 0}


def at(days=0, hour=12):
    """An ISO time on a day relative to today (UTC)."""
    return datetime.combine(utcnow().date() + timedelta(days=days), time(hour), tzinfo=timezone.utc).isoformat()


def post_task(client, family, title, assignees=(0,), **fields):
    body = {"title": title, "assignee_ids": [family["kids"][i] for i in assignees], **fields}
    response = client.post("/api/parent/tasks", json=body, headers=family["parent_h"])
    assert response.status_code == 200, response.text
    return response.json()


def finish(client, family, task, child=0):
    response = client.post(f"/api/child/tasks/{task['id']}/complete", headers=family["kid_h"][child])
    assert response.status_code == 200, response.text


def parent_summary(client, family):
    response = client.get("/api/parent/summary", headers=family["parent_h"])
    assert response.status_code == 200, response.text
    return response.json()


def kid_summary(client, family, child=0):
    response = client.get("/api/child/summary", headers=family["kid_h"][child])
    assert response.status_code == 200, response.text
    return response.json()


def kid_of(summary, name):
    return next(kid for kid in summary["kids"] if kid["name"] == name)


def add_old_completion(db, child_id, days_ago, stars=1):
    db.add(models.CompletionEvent(child_id=child_id, task_title="Long ago", stars=stars, completed_at=utcnow() - timedelta(days=days_ago)))
    db.commit()


@pytest.fixture()
def busy(client, db, family, monkeypatch):
    """Ann, Ben and Cat with a bit of everything, plus a second family whose data must never show up."""
    monkeypatch.setattr(crud, "today", lambda: date(2026, 7, 2))
    ann, ben, cat = family["kids"]
    parent_h, ann_h, ben_h = family["parent_h"], family["kid_h"][0], family["kid_h"][1]
    ids = {}
    ids["yesterday"] = post_task(client, family, "Yesterday", (0, 1), due_date=at(-1))["id"]
    post_task(client, family, "Today", due_date=at(0, 18))
    post_task(client, family, "Bed", task_type="recurring", recurrence="daily")
    post_task(client, family, "Trash", (0, 1), task_type="rotating")
    ids["dishes"] = post_task(client, family, "Dishes", requires_approval=True)["id"]
    pair = post_task(client, family, "Pair", (0, 1), stars=3)
    benchore = post_task(client, family, "Ben chore", (1,), stars=1)
    sweep = post_task(client, family, "Weekly sweep", (1,), task_type="recurring", recurrence="weekly", requires_approval=True)
    client.put(f"/api/parent/children/{ann}/currency", json={"currency": "EUR"}, headers=parent_h)
    client.put(f"/api/parent/children/{ann}/allowance", json={"target": 3, "period": "week", "amount": 12.5}, headers=parent_h)
    add_old_completion(db, ann, 8)
    add_old_completion(db, cat, 6)
    add_old_completion(db, cat, 7)
    add_old_completion(db, cat, 8)
    finish(client, family, pair)  # Ann reaches her goal: 3 coins this week
    finish(client, family, benchore, 1)
    finish(client, family, {"id": ids["dishes"]})  # waits for a parent
    client.post(f"/api/occurrences/{sweep['occurrences'][0]['id']}/complete", headers=ben_h)

    shop = client.post("/api/parent/rewards", json={"name": "Pizza", "cost": 2}, headers=parent_h).json()
    for _ in range(2):
        redemption = client.post(f"/api/child/rewards/{shop['id']}/redeem", headers=ann_h).json()
    ids["first_redemption"] = client.get("/api/child/redemptions", headers=ann_h).json()[-1]["id"]
    client.post(f"/api/parent/redemptions/{ids['first_redemption']}/fulfill", headers=parent_h)
    ids["waiting_redemption"] = redemption["id"]

    for amount, reason in ((10, "Gift"), (1, "Tip"), (1, "Tip"), (1, "Tip")):
        client.post(f"/api/parent/children/{ann}/money/transactions", json={"amount": amount, "reason": reason}, headers=parent_h)
    client.post("/api/child/money/transactions", json={"direction": "claim", "amount": 5, "reason": "Washed the car"}, headers=ann_h)
    declined = client.post("/api/child/money/transactions", json={"direction": "claim", "amount": 9, "reason": "Nope"}, headers=ann_h).json()
    client.post(f"/api/parent/money/transactions/{declined['id']}/decide", json={"approve": False}, headers=parent_h)
    client.post("/api/child/money/transactions", json={"direction": "debt", "amount": 3, "reason": "Broke a cup"}, headers=ben_h)
    client.post(
        f"/api/parent/children/{ben}/investments",
        json={"name": "Savings", "principal": 1000, "start_date": "2026-01-01", "end_date": "2027-01-01", "annual_rate": 10},
        headers=parent_h,
    )
    client.post("/api/child/suggestions", json={"title": "Wash the car"}, headers=ben_h)
    client.post("/api/child/suggestions", json={"title": "Walk the dog"}, headers=ann_h)
    client.post("/api/child/reward-suggestions", json={"name": "Bike ride", "cost": 3}, headers=ben_h)

    # Another family with the same kinds of data, under other names.
    dad = make_user(db, "dad", models.UserRole.parent, full_name="Dad")
    eve = make_user(db, "eve", models.UserRole.child, family_id=dad.family_id)
    other = {"family_id": dad.family_id, "parent": dad.id, "kids": [eve.id], "parent_h": login(client, "dad"), "kid_h": [login(client, "eve")]}
    post_task(client, other, "Eve's missions", due_date=at(-1), requires_approval=True)
    finish(client, other, client.get("/api/parent/tasks", headers=other["parent_h"]).json()[0])
    add_old_completion(db, eve.id, 1)
    client.put(f"/api/parent/children/{eve.id}/allowance", json={"target": 1, "period": "week", "amount": 99}, headers=other["parent_h"])
    client.post("/api/child/money/transactions", json={"direction": "claim", "amount": 77, "reason": "Eve's money"}, headers=other["kid_h"][0])
    client.post("/api/child/suggestions", json={"title": "Eve's idea"}, headers=other["kid_h"][0])
    client.post("/api/child/reward-suggestions", json={"name": "Eve's reward", "cost": 1}, headers=other["kid_h"][0])
    client.post(f"/api/parent/children/{eve.id}/investments", json={"name": "Eve's fund", "principal": 5, "start_date": "2026-01-01", "end_date": "2027-01-01", "annual_rate": 1}, headers=other["parent_h"])
    other_shop = client.post("/api/parent/rewards", json={"name": "Eve's prize", "cost": 1}, headers=other["parent_h"]).json()
    client.post(f"/api/child/rewards/{other_shop['id']}/redeem", headers=other["kid_h"][0])
    return {**ids, "other": other}


# ---------------------------------------------------------------- the parent's summary


def test_the_parent_summary_covers_every_kid_with_their_numbers(client, family, busy):
    summary = parent_summary(client, family)

    assert set(summary) == {"generated_at", "family_name", "kids", "attention", "completed_last_7_days", "investments"}
    assert summary["family_name"] == "Smiths"
    assert abs(datetime.fromisoformat(summary["generated_at"]) - utcnow()) < timedelta(minutes=1)
    assert [kid["name"] for kid in summary["kids"]] == ["Ann", "Ben", "Cat"]
    ann, ben, cat = summary["kids"]
    assert set(ann) == {
        "child_id", "name", "avatar", "currency", "stars_earned", "stars_spent", "stars_balance", "streak_days", "badges_earned",
        "missions", "allowance", "money_balance", "investments_current_value", "investments_final_value",
    }
    assert (ann["child_id"], ann["avatar"], ann["currency"], ben["currency"]) == (family["kids"][0], None, "EUR", "HUF")
    assert (ann["stars_earned"], ann["stars_spent"], ann["stars_balance"], ann["streak_days"], ann["badges_earned"]) == (4, 4, 0, 1, 1)
    assert ann["missions"] == {"todo": 4, "working": 0, "waiting": 1, "done": 1, "overdue": 1, "due_today": 2}
    assert ann["allowance"] == {"target": 3, "period": "week", "coins": 3, "earned": True, "amount": 12.5}
    assert ann["money_balance"] == 25.5  # 13 from the parent and the allowance; the pending claim does not count
    assert (ann["investments_current_value"], ann["investments_final_value"]) == (0, 0)
    assert (ben["stars_earned"], ben["stars_spent"], ben["stars_balance"], ben["streak_days"], ben["badges_earned"]) == (1, 0, 1, 1, 1)
    assert ben["missions"] == {"todo": 1, "working": 1, "waiting": 1, "done": 1, "overdue": 1, "due_today": 0}
    assert ben["allowance"] == {"target": None, "period": "week", "coins": 1, "earned": False, "amount": None}
    investments = client.get(f"/api/parent/children/{family['kids'][1]}/investments", headers=family["parent_h"]).json()
    assert (ben["investments_current_value"], ben["investments_final_value"]) == (investments["totals"]["current_value"], 1100)
    assert 1000 < ben["investments_current_value"] < 1100
    assert (cat["stars_earned"], cat["streak_days"], cat["missions"], cat["money_balance"]) == (3, 0, ZERO_COUNTS, 0)


def test_the_parent_summary_lists_what_needs_attention(client, family, busy):
    attention = parent_summary(client, family)["attention"]

    assert set(attention) == {"approvals", "reward_requests", "money_requests", "mission_ideas", "reward_ideas"}
    dishes = busy["dishes"]
    [sweep] = [t for t in client.get("/api/parent/tasks", headers=family["parent_h"]).json() if t["title"] == "Weekly sweep"]
    assert attention["approvals"] == [
        {"child_name": "Ann", "mission_title": "Dishes", "task_id": dishes},
        {"child_name": "Ben", "mission_title": "Weekly sweep", "task_id": sweep["id"]},
    ]
    [reward] = attention["reward_requests"]
    assert (reward["child_name"], reward["reward_name"]) == ("Ann", "Pizza")
    assert datetime.fromisoformat(reward["created_at"]).tzinfo is not None
    assert [(m["child_name"], m["amount"], m["reason"]) for m in attention["money_requests"]] == [("Ann", 5, "Washed the car"), ("Ben", -3, "Broke a cup")]
    assert all(set(m) == {"child_name", "amount", "reason", "created_at"} for m in attention["money_requests"])
    assert (attention["mission_ideas"], attention["reward_ideas"]) == (2, 1)


def test_the_parent_summary_counts_the_last_seven_days_and_lists_investments(client, family, busy):
    summary = parent_summary(client, family)

    # Cat's lines 6 days ago count, 7 and 8 days ago do not; Ann's old one does not.
    assert summary["completed_last_7_days"] == [{"child_name": "Ann", "count": 1}, {"child_name": "Ben", "count": 1}, {"child_name": "Cat", "count": 1}]
    [savings] = summary["investments"]
    assert set(savings) == {"child_name", "name", "principal", "start_date", "end_date", "annual_rate", "earned", "current_value", "final_value", "status", "currency"}
    listed = client.get(f"/api/parent/children/{family['kids'][1]}/investments", headers=family["parent_h"]).json()["items"][0]
    assert savings == {**{key: listed[key] for key in savings if key in listed}, "child_name": "Ben", "currency": "HUF"}
    assert (savings["status"], savings["final_value"], savings["annual_rate"]) == ("running", 1100, 10)


def test_nothing_from_another_family_shows_up(client, family, busy):
    text = client.get("/api/parent/summary", headers=family["parent_h"]).text
    assert "Eve" not in text and "Dad" not in text
    other = busy["other"]

    summary = parent_summary(client, other)

    assert [kid["name"] for kid in summary["kids"]] == ["Eve"]
    assert summary["family_name"] == "dad family"
    assert summary["kids"][0]["missions"] == {"todo": 0, "working": 0, "waiting": 1, "done": 0, "overdue": 0, "due_today": 0}
    assert summary["attention"]["money_requests"][0]["reason"] == "Eve's money"
    assert [a["mission_title"] for a in summary["attention"]["approvals"]] == ["Eve's missions"]
    assert (summary["attention"]["mission_ideas"], summary["attention"]["reward_ideas"]) == (1, 1)
    assert [r["reward_name"] for r in summary["attention"]["reward_requests"]] == ["Eve's prize"]
    assert [i["name"] for i in summary["investments"]] == ["Eve's fund"]
    assert summary["completed_last_7_days"] == [{"child_name": "Eve", "count": 1}]
    assert "Ann" not in client.get("/api/child/summary", headers=other["kid_h"][0]).text


def test_an_empty_family_has_empty_lists_and_zeros(client, db):
    make_user(db, "lonely", models.UserRole.parent, full_name="Lonely")

    response = client.get("/api/parent/summary", headers=login(client, "lonely"))

    assert response.status_code == 200
    summary = response.json()
    assert summary["family_name"] == "lonely family"
    assert (summary["kids"], summary["completed_last_7_days"], summary["investments"]) == ([], [], [])
    assert summary["attention"] == {"approvals": [], "reward_requests": [], "money_requests": [], "mission_ideas": 0, "reward_ideas": 0}


def test_a_kid_without_anything_has_zeros(client, family):
    summary = parent_summary(client, family)

    assert [kid["name"] for kid in summary["kids"]] == ["Ann", "Ben", "Cat"]
    for kid in summary["kids"]:
        assert (kid["stars_earned"], kid["stars_spent"], kid["stars_balance"], kid["streak_days"], kid["badges_earned"]) == (0, 0, 0, 0, 0)
        assert kid["missions"] == ZERO_COUNTS
        assert kid["allowance"] == {"target": None, "period": "week", "coins": 0, "earned": False, "amount": None}
        assert (kid["money_balance"], kid["investments_current_value"], kid["investments_final_value"]) == (0, 0, 0)
    assert summary["completed_last_7_days"] == [{"child_name": name, "count": 0} for name in ("Ann", "Ben", "Cat")]


# ---------------------------------------------------------------- the kid's summary


def test_the_kid_summary_has_their_own_numbers(client, family, busy):
    summary = kid_summary(client, family)

    assert set(summary) == {"generated_at", "name", "currency", "stars", "missions", "allowance", "money", "investments", "rewards"}
    assert (summary["name"], summary["currency"]) == ("Ann", "EUR")
    assert summary["stars"] == {"earned": 4, "spent": 4, "balance": 0, "streak_days": 1, "badges_earned": 1, "badges_total": 6}
    assert summary["missions"]["counts"] == {"todo": 4, "working": 0, "waiting": 1, "done": 1, "overdue": 1, "due_today": 2}
    assert summary["allowance"] == {"target": 3, "period": "week", "coins": 3, "earned": True, "amount": 12.5}
    assert summary["investments"] == []
    assert summary["rewards"]["redeemed_count"] == 1
    [waiting] = summary["rewards"]["waiting"]
    assert waiting["reward_name"] == "Pizza" and set(waiting) == {"reward_name", "created_at"}


def test_the_kid_summary_lists_open_missions_by_due_date(client, family, busy):
    ann = kid_summary(client, family)["missions"]["open"]
    ben = kid_summary(client, family, 1)["missions"]["open"]

    assert [(m["title"], m["kind"], m["status"]) for m in ann] == [
        ("Yesterday", "one_time", "overdue"),
        ("Bed", "repeating", "todo"),
        ("Today", "one_time", "todo"),
        ("Dishes", "one_time", "waiting"),
        ("Trash", "turns", "todo"),
    ]
    assert set(ann[0]) == {"task_id", "title", "kind", "due_date", "status"}
    assert ann[0]["task_id"] == busy["yesterday"] and ann[0]["due_date"].startswith(at(-1)[:13])
    assert [m["due_date"] is None for m in ann] == [False, False, False, True, True]
    assert [(m["title"], m["kind"], m["status"]) for m in ben] == [
        ("Yesterday", "one_time", "overdue"),
        ("Weekly sweep", "repeating", "waiting"),
        ("Pair", "one_time", "working"),
    ]


def test_the_kid_summary_has_the_money_and_the_last_five_lines(client, family, busy):
    money = kid_summary(client, family)["money"]

    everything = client.get("/api/child/money", headers=family["kid_h"][0]).json()
    assert len(everything["transactions"]) == 7
    assert money["recent"] == everything["transactions"][:5]
    assert (money["balance"], money["pending_count"]) == (25.5, 1)
    assert set(money) == {"balance", "pending_count", "recent"}
    ben = kid_summary(client, family, 1)
    assert (ben["money"]["balance"], ben["money"]["pending_count"], len(ben["money"]["recent"])) == (0, 1, 1)


def test_the_kid_summary_lists_their_investments_without_the_kids_name(client, family, busy):
    summary = kid_summary(client, family, 1)

    [savings] = summary["investments"]
    assert set(savings) == {"name", "principal", "start_date", "end_date", "annual_rate", "earned", "current_value", "final_value", "status", "currency"}
    assert (savings["name"], savings["currency"], savings["status"]) == ("Savings", "HUF", "running")
    assert kid_summary(client, family, 2)["investments"] == []


def test_a_kid_without_anything_gets_an_empty_summary(client, family):
    summary = kid_summary(client, family, 2)

    assert summary["name"] == "Cat"
    assert summary["stars"] == {"earned": 0, "spent": 0, "balance": 0, "streak_days": 0, "badges_earned": 0, "badges_total": 6}
    assert summary["missions"] == {"counts": ZERO_COUNTS, "open": []}
    assert summary["allowance"] == {"target": None, "period": "week", "coins": 0, "earned": False, "amount": None}
    assert summary["money"] == {"balance": 0, "pending_count": 0, "recent": []}
    assert summary["investments"] == []
    assert summary["rewards"] == {"waiting": [], "redeemed_count": 0}


# ---------------------------------------------------------------- what counts as what


def test_each_mission_has_the_status_the_app_shows(client, family):
    ann_h = family["kid_h"][0]
    failed = post_task(client, family, "A failed one")
    client.post(f"/api/tasks/{failed['id']}/status", json={"status": "failed"}, headers=ann_h)
    working = post_task(client, family, "B working", task_type="recurring", recurrence="daily")
    client.put(f"/api/occurrences/{working['occurrences'][0]['id']}/status", json={"status": "in_progress"}, headers=family["parent_h"])
    done = post_task(client, family, "C done", task_type="recurring", recurrence="daily")
    client.put(f"/api/occurrences/{done['occurrences'][0]['id']}/status", json={"status": "completed"}, headers=family["parent_h"])
    missed = post_task(client, family, "D missed", task_type="recurring", recurrence="daily")
    client.put(f"/api/occurrences/{missed['occurrences'][0]['id']}/status", json={"status": "failed"}, headers=family["parent_h"])
    post_task(client, family, "E later", task_type="recurring", recurrence="daily", start_date=at(1, 0))
    post_task(client, family, "F not her turn", (1, 0), task_type="rotating")
    late = post_task(client, family, "G late and waiting", due_date=at(-1), requires_approval=True)
    finish(client, family, late)
    today = post_task(client, family, "H today and waiting", due_date=at(0, 18), requires_approval=True)
    finish(client, family, today)
    finished = post_task(client, family, "I finished late", due_date=at(-1))
    finish(client, family, finished)
    post_task(client, family, "J weekly", task_type="recurring", recurrence="weekly", start_date=at(-3, 0))

    ann = kid_of(parent_summary(client, family), "Ann")
    ben = kid_of(parent_summary(client, family), "Ben")
    opened = kid_summary(client, family)["missions"]

    assert ann["missions"] == {"todo": 2, "working": 1, "waiting": 2, "done": 2, "overdue": 1, "due_today": 1}
    assert ben["missions"] == {"todo": 1, "working": 0, "waiting": 0, "done": 0, "overdue": 0, "due_today": 0}
    assert opened["counts"] == ann["missions"]
    assert [(m["title"], m["status"]) for m in opened["open"]] == [
        ("J weekly", "overdue"),
        ("G late and waiting", "waiting"),
        ("B working", "working"),
        ("H today and waiting", "waiting"),
        ("A failed one", "todo"),
    ]


def test_the_open_list_is_capped_at_fifty_and_the_counts_are_not(client, family):
    for number in range(52):
        post_task(client, family, f"Mission {number:02}", due_date=at(number + 1))

    missions = kid_summary(client, family)["missions"]

    assert missions["counts"]["todo"] == 52
    assert [m["title"] for m in missions["open"]] == [f"Mission {number:02}" for number in range(50)]


# ---------------------------------------------------------------- who may ask


def test_each_summary_is_for_its_own_role(client, family):
    for url, wrong in (("/api/parent/summary", family["kid_h"][0]), ("/api/child/summary", family["parent_h"])):
        assert client.get(url, headers=wrong).status_code == 403
        assert client.get(url).status_code == 401
