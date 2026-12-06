from datetime import datetime, timedelta, timezone

import pytest

from app import crud, models
from app.timeutil import utcnow
from conftest import PASSWORD, make_user


def set_allowance(client, family, target=5, period="week", amount=12.5, child=0):
    response = client.put(
        f"/api/parent/children/{family['kids'][child]}/allowance",
        json={"target": target, "period": period, "amount": amount},
        headers=family["parent_h"],
    )
    assert response.status_code == 200, response.text
    return response.json()


def complete_mission(client, family, stars, child=0):
    task = client.post("/api/parent/tasks", json={"title": f"{stars} stars", "stars": stars, "assignee_ids": [family["kids"][child]]}, headers=family["parent_h"]).json()
    assert client.post(f"/api/child/tasks/{task['id']}/complete", headers=family["kid_h"][child]).status_code == 200


def add_change(client, family, kind, amount, child=0):
    response = client.post(f"/api/parent/children/{family['kids'][child]}/coin-changes", json={"kind": kind, "amount": amount, "reason": "Because"}, headers=family["parent_h"])
    assert response.status_code == 200, response.text


def money(client, family, child=0):
    return client.get(f"/api/parent/children/{family['kids'][child]}/money", headers=family["parent_h"]).json()


def allowance_lines(client, family, child=0):
    return [t for t in money(client, family, child)["transactions"] if t["created_by_role"] == "system"]


def kinds_in_inbox(client, headers):
    """What the kid was told, leaving out the notes about the missions they were given."""
    return [n["kind"] for n in client.get("/api/me/notifications", headers=headers).json() if n["kind"] != "mission_assigned"]


def on(monkeypatch, year, month, day):
    monkeypatch.setattr(crud, "utcnow", lambda: datetime(year, month, day, 12, 0, tzinfo=timezone.utc))


def test_reaching_the_goal_adds_one_confirmed_cash_flow_line(client, family):
    set_allowance(client, family, target=5, amount=12.5)
    complete_mission(client, family, 4)
    assert money(client, family)["transactions"] == []

    complete_mission(client, family, 2)

    [line] = money(client, family)["transactions"]
    view = client.get("/api/child/allowance", headers=family["kid_h"][0]).json()
    assert set(line) == {"id", "amount", "reason", "status", "created_by_name", "created_by_role", "source", "created_at", "decided_by_name", "decided_at"}
    assert (line["amount"], line["status"], line["created_by_name"], line["created_by_role"]) == (12.5, "confirmed", "Allowance", "system")
    assert line["source"] == f"allowance:{view['period_start']}"
    assert line["reason"].startswith("Allowance earned (week ") and line["reason"].endswith(")")
    assert (line["decided_by_name"], line["decided_at"]) == (None, None)
    assert client.get("/api/child/money", headers=family["kid_h"][0]).json()["transactions"] == [line]


def test_the_kid_gets_no_notice_beyond_the_goal_one(client, family):
    set_allowance(client, family, target=3)
    complete_mission(client, family, 3)

    assert kinds_in_inbox(client, family["kid_h"][0]) == ["allowance_earned"]
    assert len(allowance_lines(client, family)) == 1


def test_the_line_counts_in_the_balance_next_to_other_lines(client, family):
    set_allowance(client, family, target=3, amount=20)
    complete_mission(client, family, 3)
    client.post(f"/api/parent/children/{family['kids'][0]}/money/transactions", json={"amount": -2.5, "reason": "Sweets"}, headers=family["parent_h"])
    client.post("/api/child/money/transactions", json={"direction": "claim", "amount": 100, "reason": "Washed the car"}, headers=family["kid_h"][0])

    assert money(client, family)["balance"] == 17.5
    assert client.get("/api/child/money", headers=family["kid_h"][0]).json()["balance"] == 17.5


def test_checking_the_goal_again_or_dipping_and_climbing_back_adds_nothing(client, family, db):
    set_allowance(client, family, target=5)
    complete_mission(client, family, 5)
    complete_mission(client, family, 1)
    add_change(client, family, "bad", 10)
    set_allowance(client, family, target=5)
    add_change(client, family, "good", 10)
    assert len(allowance_lines(client, family)) == 1

    # Even when nobody remembers telling the kid, the line is not added twice.
    db.query(models.Notification).delete()
    db.commit()
    set_allowance(client, family, target=5)

    assert len(allowance_lines(client, family)) == 1


def test_each_period_adds_its_own_line(client, family, monkeypatch):
    set_allowance(client, family, target=3, amount=10)
    complete_mission(client, family, 3)
    monkeypatch.setattr(crud, "utcnow", lambda: utcnow() + timedelta(days=7))
    complete_mission(client, family, 3)

    lines = allowance_lines(client, family)

    assert len(lines) == 2
    assert lines[0]["source"] != lines[1]["source"]
    assert money(client, family)["balance"] == 20


def test_only_the_kid_who_earned_it_gets_a_line(client, family):
    set_allowance(client, family, target=3, child=0)
    set_allowance(client, family, target=3, child=1)
    complete_mission(client, family, 3, child=1)

    assert allowance_lines(client, family, 0) == []
    assert len(allowance_lines(client, family, 1)) == 1
    assert money(client, family, 2)["transactions"] == []


@pytest.mark.parametrize("amount", [None, 0])
def test_without_an_amount_nothing_is_added(client, family, amount):
    set_allowance(client, family, target=3, amount=amount)
    complete_mission(client, family, 3)

    assert money(client, family) == {"child_id": family["kids"][0], "currency": "HUF", "balance": 0, "transactions": []}
    assert kinds_in_inbox(client, family["kid_h"][0]) == ["allowance_earned"]


@pytest.mark.parametrize(
    "period, day, label",
    [
        ("week", (2026, 12, 2), "Allowance earned (week 30 Nov to 6 Dec)"),
        ("week", (2026, 12, 30), "Allowance earned (week 28 Dec to 3 Jan)"),
        ("week", (2026, 11, 9), "Allowance earned (week 9 Nov to 15 Nov)"),
        ("month", (2026, 12, 2), "Allowance earned (December 2026)"),
        ("month", (2027, 2, 28), "Allowance earned (February 2027)"),
    ],
)
def test_the_reason_names_the_period(client, family, monkeypatch, period, day, label):
    on(monkeypatch, *day)
    set_allowance(client, family, target=3, period=period)
    complete_mission(client, family, 3)

    [line] = allowance_lines(client, family)

    assert line["reason"] == label
    assert line["source"] == f"allowance:{crud.period_bounds(period, datetime(*day).date())[0].isoformat()}"


def test_the_amount_is_exact_in_minor_units(client, family):
    set_allowance(client, family, target=3, amount=0.07)
    complete_mission(client, family, 3)

    assert allowance_lines(client, family)[0]["amount"] == 0.07


def test_a_removed_parent_does_not_change_the_line(client, db, family):
    set_allowance(client, family, target=3)
    complete_mission(client, family, 3)
    dad = make_user(db, "dad", models.UserRole.parent, family_id=family["family_id"])

    client.delete(f"/api/parent/members/{dad.id}", headers=family["parent_h"])

    [line] = allowance_lines(client, family)
    assert (line["created_by_name"], line["created_by_role"]) == ("Allowance", "system")


def test_a_family_reset_clears_the_line_and_the_goal_can_be_earned_again(client, family, db):
    set_allowance(client, family, target=3)
    complete_mission(client, family, 3)
    assert len(allowance_lines(client, family)) == 1

    assert client.post("/api/parent/family/reset", json={"confirm": "Smiths", "password": PASSWORD}, headers=family["parent_h"]).status_code == 200

    assert money(client, family)["transactions"] == []
    assert db.query(models.MoneyTransaction).count() == 0
    complete_mission(client, family, 3)
    assert len(allowance_lines(client, family)) == 1
