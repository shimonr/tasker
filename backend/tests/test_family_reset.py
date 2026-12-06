import pytest

from app import models
from conftest import PASSWORD, login, make_user

PNG = "data:image/png;base64,iVBORw0KGgo="


def reset(client, headers, confirm="Smiths", password=PASSWORD):
    return client.post("/api/parent/family/reset", json={"confirm": confirm, "password": password}, headers=headers)


def fill_family(client, family):
    """Give a family some history in every list the reset clears."""
    ann, ben, cat = family["kids"]
    parent_h, ann_h, ben_h = family["parent_h"], family["kid_h"][0], family["kid_h"][1]
    dishes = client.post("/api/parent/tasks", json={"title": "Dishes", "assignee_ids": [ann, ben]}, headers=parent_h).json()
    client.post("/api/parent/tasks", json={"title": "Trash", "task_type": "rotating", "assignee_ids": [ann, cat]}, headers=parent_h)
    client.post("/api/parent/tasks", json={"title": "Bed", "task_type": "recurring", "recurrence": "daily", "assignee_ids": [cat]}, headers=parent_h)
    reward = client.post("/api/parent/rewards", json={"name": "Pizza night", "cost": 1}, headers=parent_h).json()
    client.post("/api/parent/announcements", json={"title": "Hello", "message": "Pizza on Friday", "audience": "all_kids"}, headers=parent_h)
    client.post(f"/api/child/tasks/{dishes['id']}/complete", headers=ann_h)
    client.post(f"/api/child/rewards/{reward['id']}/redeem", headers=ann_h)
    client.post(f"/api/parent/children/{ann}/coin-changes", json={"kind": "good", "amount": 2, "reason": "Helped"}, headers=parent_h)
    client.post("/api/child/suggestions", json={"title": "Wash the car"}, headers=ben_h)
    client.post("/api/child/reward-suggestions", json={"name": "Bike ride", "cost": 3}, headers=ben_h)
    client.put(f"/api/parent/members/{ann}", json={"avatar": "🦄"}, headers=parent_h)
    client.put(f"/api/parent/children/{ann}/currency", json={"currency": "EUR"}, headers=parent_h)
    client.post(f"/api/parent/children/{ann}/money/transactions", json={"amount": 25.5, "reason": "Birthday"}, headers=parent_h)
    client.post("/api/child/money/transactions", json={"direction": "debt", "amount": 4, "reason": "Borrowed"}, headers=ann_h)
    client.post(f"/api/parent/children/{ben}/investments", json={"name": "Savings", "principal": 100, "start_date": "2026-01-01", "end_date": "2027-01-01", "annual_rate": 5}, headers=parent_h)


@pytest.fixture()
def neighbours(db, client):
    """A second family, with its own parent and three kids, filled with the same history."""
    dad = make_user(db, "dad", models.UserRole.parent, full_name="Dad")
    kids = [make_user(db, name, models.UserRole.child, family_id=dad.family_id) for name in ("eve", "fay", "gus")]
    other = {
        "family_id": dad.family_id,
        "parent": dad.id,
        "kids": [kid.id for kid in kids],
        "parent_h": login(client, "dad"),
        "kid_h": [login(client, kid.username) for kid in kids],
    }
    fill_family(client, other)
    return other


def family_lists(client, family):
    """Everything the reset is meant to clear, as the family's people see it."""
    parent_h = family["parent_h"]
    return {
        "tasks": client.get("/api/parent/tasks", headers=parent_h).json(),
        "rewards": client.get("/api/parent/rewards", headers=parent_h).json(),
        "redemptions": client.get("/api/parent/redemptions", headers=parent_h).json(),
        "suggestions": client.get("/api/parent/suggestions", headers=parent_h).json(),
        "reward_suggestions": client.get("/api/parent/reward-suggestions", headers=parent_h).json(),
        "announcements": client.get("/api/parent/announcements", headers=parent_h).json(),
        "money": [client.get(f"/api/parent/children/{kid}/money", headers=parent_h).json() for kid in family["kids"]],
        "investments": [client.get(f"/api/parent/children/{kid}/investments", headers=parent_h).json() for kid in family["kids"]],
        "inboxes": {
            headers["Authorization"]: client.get("/api/me/notifications", headers=headers).json()
            for headers in [parent_h, *family["kid_h"]]
        },
    }


def test_reset_clears_the_family_history_but_keeps_its_people_and_its_photo(client, db, family):
    fill_family(client, family)
    client.put("/api/parent/family/photo", json={"data_url": PNG}, headers=family["parent_h"])
    ann, ben, cat = family["kids"]
    before = family_lists(client, family)
    assert before["tasks"] and before["rewards"] and before["redemptions"] and before["announcements"]
    assert all(before["inboxes"].values())
    assert len(before["money"][0]["transactions"]) == 2 and len(before["investments"][1]["items"]) == 1

    response = reset(client, family["parent_h"])

    assert response.status_code == 200, response.text
    assert set(response.json()) == {"message"}
    lists = family_lists(client, family)
    assert lists["tasks"] == []
    assert lists["rewards"] == []
    assert lists["redemptions"] == []
    assert lists["suggestions"] == [] and lists["reward_suggestions"] == []
    assert lists["announcements"] == []
    assert all(inbox == [] for inbox in lists["inboxes"].values())
    for view in lists["money"]:
        assert (view["transactions"], view["balance"]) == ([], 0)
    assert all(view["items"] == [] and view["totals"]["principal"] == 0 for view in lists["investments"])
    # Only a reset removes cash flow lines and investments; the kids' currency is kept.
    assert lists["money"][0]["currency"] == lists["investments"][0]["currency"] == "EUR"
    assert client.get("/api/child/allowance", headers=family["kid_h"][0]).json()["currency"] == "EUR"
    for headers in family["kid_h"]:
        assert client.get("/api/child/stats", headers=headers).json()["stars"] == 0
        allowance = client.get("/api/child/allowance", headers=headers).json()
        assert (allowance["coins"], allowance["changes"]) == (0, [])
        assert client.get("/api/child/tasks", headers=headers).json() == []
    assert client.get("/api/parent/tasks/stats", headers=family["parent_h"]).json()["total_tasks"] == 0
    for model in (models.Task, models.TaskAssignment, models.TaskOccurrence, models.TaskEvent, models.CompletionEvent, models.CoinChange, models.Redemption, models.MoneyTransaction, models.Investment):
        assert db.query(model).count() == 0

    # The people stay: their accounts, names, avatars, sign-in details and the family itself.
    assert [c["id"] for c in client.get("/api/parent/children", headers=family["parent_h"]).json()] == [cat, ben, ann]
    family_view = client.get("/api/family", headers=family["parent_h"]).json()
    assert (family_view["name"], family_view["avatar_photo"], len(family_view["members"])) == ("Smiths", PNG, 4)
    assert next(m for m in family_view["members"] if m["id"] == ann)["avatar"] == "🦄"
    assert login(client, "ann")  # the password still works
    assert client.get("/api/me", headers=family["parent_h"]).json()["email"] == "parent@example.com"


def test_the_family_can_start_again_after_a_reset(client, family):
    fill_family(client, family)
    reset(client, family["parent_h"])

    created = client.post("/api/parent/tasks", json={"title": "Fresh start", "assignee_ids": family["kids"][:1]}, headers=family["parent_h"])

    assert created.status_code == 200
    assert [t["title"] for t in client.get("/api/parent/tasks", headers=family["parent_h"]).json()] == ["Fresh start"]


def test_only_the_family_is_touched_by_a_reset(client, neighbours, family):
    fill_family(client, family)
    before = family_lists(client, neighbours)
    assert len(before["tasks"]) == 3 and len(before["inboxes"][neighbours["kid_h"][0]["Authorization"]]) > 0

    assert reset(client, family["parent_h"]).status_code == 200

    assert family_lists(client, neighbours) == before
    assert family_lists(client, family)["tasks"] == []


def test_a_wrong_name_is_rejected_and_nothing_is_deleted(client, family):
    fill_family(client, family)
    before = family_lists(client, family)

    for confirm in ("smiths", "Smiths ", "Jones", ""):
        response = reset(client, family["parent_h"], confirm=confirm)
        assert response.status_code == 400, confirm
        assert response.json()["detail"] == "Type the family name exactly to reset it."
    assert client.post("/api/parent/family/reset", json={}, headers=family["parent_h"]).status_code == 422
    assert client.post("/api/parent/family/reset", json={"confirm": "Smiths"}, headers=family["parent_h"]).status_code == 422  # the password is required
    assert family_lists(client, family) == before


def test_children_cannot_reset_the_family(client, family):
    fill_family(client, family)
    before = family_lists(client, family)

    for headers in family["kid_h"]:
        assert reset(client, headers).status_code == 403
    assert family_lists(client, family) == before


def test_only_the_family_owner_can_reset_it_and_a_second_parent_cannot(client, db, family):
    fill_family(client, family)
    before = family_lists(client, family)
    make_user(db, "dad", models.UserRole.parent, full_name="Dad", family_id=family["family_id"])

    refused = reset(client, login(client, "dad"))
    assert refused.status_code == 403 and refused.json()["detail"] == "Only the family owner can do this."
    assert family_lists(client, family) == before

    assert reset(client, family["parent_h"]).status_code == 200
    assert family_lists(client, family)["tasks"] == []


def test_the_reset_needs_the_callers_own_password_and_wrong_ones_are_limited(client, family):
    fill_family(client, family)
    before = family_lists(client, family)

    for _ in range(5):
        wrong = reset(client, family["parent_h"], password="not-my-password")
        assert wrong.status_code == 403 and wrong.json()["detail"] == "Wrong password."
    # The sixth try is refused without looking at the password, so it cannot be guessed by trying on.
    blocked = reset(client, family["parent_h"])
    assert blocked.status_code == 429 and int(blocked.headers["Retry-After"]) > 0
    assert family_lists(client, family) == before


def test_a_right_password_with_a_wrong_name_still_keeps_the_family(client, family):
    assert reset(client, family["parent_h"], confirm="Jones").status_code == 400
    assert reset(client, family["parent_h"], password="x").status_code == 403
