from app import models, push
from conftest import login, make_user

STARTER_REWARDS = [
    ("Pizza night", "🍕", 5),
    ("Movie night", "🎬", 3),
    ("Extra screen hour", "📺", 2),
    ("Ice cream", "🍦", 2),
    ("Bakery morning", "🥐", 4),
    ("Park trip", "🌳", 4),
    ("Game time", "🎮", 3),
    ("Baking together", "🧁", 3),
    ("Sleep-in", "😴", 4),
]


def post_task(client, family, **fields):
    body = {"title": "Chore", "assignee_ids": family["kids"][:1], "task_type": "adhoc", **fields}
    response = client.post("/api/parent/tasks", json=body, headers=family["parent_h"])
    assert response.status_code == 200, response.text
    return response.json()


def stars_earned(client, kid_h):
    return client.get("/api/child/stats", headers=kid_h).json()["stars"]


def test_a_mission_pays_its_reward_size_in_gold_stars(client, family):
    big = post_task(client, family, title="Big", stars=7, priority="Low")
    default = post_task(client, family, title="Default", priority="High")
    assert (big["stars"], default["stars"]) == (7, 3)

    client.post(f"/api/child/tasks/{big['id']}/complete", headers=family["kid_h"][0])
    assert stars_earned(client, family["kid_h"][0]) == 7
    client.post(f"/api/child/tasks/{default['id']}/complete", headers=family["kid_h"][0])
    assert stars_earned(client, family["kid_h"][0]) == 10


def test_reward_size_must_be_between_one_and_ten(client, family):
    for stars in (0, 11):
        response = client.post("/api/parent/tasks", json={"title": "x", "assignee_ids": [family["kids"][0]], "stars": stars}, headers=family["parent_h"])
        assert response.status_code == 422


def test_a_parent_cannot_create_missions_before_adding_a_kid(client, db):
    lonely = make_user(db, "lonely", models.UserRole.parent)
    response = client.post("/api/parent/tasks", json={"title": "Bins", "assignee_ids": []}, headers=login(client, lonely.username))
    assert response.status_code == 400
    assert response.json() == {"detail": "Add a kid before creating missions."}


def test_the_shop_has_starter_rewards_for_parents_only(client, family):
    bank = client.get("/api/parent/reward-bank", headers=family["parent_h"]).json()
    assert [(r["name"], r["emoji"], r["cost"]) for r in bank] == STARTER_REWARDS
    assert client.get("/api/parent/reward-bank", headers=family["kid_h"][0]).status_code == 403


def test_a_kid_suggests_a_reward_and_the_parent_adds_it_to_the_shop(client, family, monkeypatch):
    calls = []
    monkeypatch.setattr(push, "notify", lambda *args: calls.append(args))
    kid = family["kid_h"][0]

    idea = client.post("/api/child/reward-suggestions", json={"name": "Pancakes", "emoji": "🥞", "cost": 3}, headers=kid).json()

    assert idea["name"] == "Pancakes" and idea["cost"] == 3 and idea["child_name"] == "Ann"
    assert calls == [(family["parent"], "New reward idea! 🎁", "Ann wants: Pancakes", "/parent")]
    assert [s["id"] for s in client.get("/api/parent/reward-suggestions", headers=family["parent_h"]).json()] == [idea["id"]]

    reward = client.post(f"/api/parent/reward-suggestions/{idea['id']}/approve", headers=family["parent_h"]).json()

    assert (reward["name"], reward["emoji"], reward["cost"]) == ("Pancakes", "🥞", 3)
    assert client.get("/api/parent/reward-suggestions", headers=family["parent_h"]).json() == []
    assert "Pancakes" in [r["name"] for r in client.get("/api/child/rewards", headers=kid).json()]


def test_the_parent_can_change_the_cost_when_approving(client, family):
    idea = client.post("/api/child/reward-suggestions", json={"name": "Cinema", "cost": 2}, headers=family["kid_h"][0]).json()

    reward = client.post(f"/api/parent/reward-suggestions/{idea['id']}/approve", json={"cost": 6}, headers=family["parent_h"]).json()

    assert reward["cost"] == 6


def test_declining_a_reward_idea_removes_it(client, family):
    idea = client.post("/api/child/reward-suggestions", json={"name": "Pony", "cost": 9}, headers=family["kid_h"][0]).json()

    assert client.post(f"/api/parent/reward-suggestions/{idea['id']}/decline", headers=family["parent_h"]).json() == {"message": "Reward idea declined."}
    assert client.get("/api/parent/reward-suggestions", headers=family["parent_h"]).json() == []


def test_reward_ideas_stay_inside_the_family_and_follow_the_roles(client, family, db):
    make_user(db, "other", models.UserRole.parent)
    other_h = login(client, "other")
    idea = client.post("/api/child/reward-suggestions", json={"name": "Pony", "cost": 9}, headers=family["kid_h"][0]).json()
    approve, decline = f"/api/parent/reward-suggestions/{idea['id']}/approve", f"/api/parent/reward-suggestions/{idea['id']}/decline"

    assert client.post(approve, headers=other_h).status_code == 404
    assert client.post(decline, headers=other_h).status_code == 404
    assert client.post("/api/parent/reward-suggestions/9999/approve", headers=family["parent_h"]).status_code == 404
    assert client.get("/api/parent/reward-suggestions", headers=other_h).json() == []
    assert client.post("/api/child/reward-suggestions", json={"name": "Pony", "cost": 9}, headers=family["parent_h"]).status_code == 403
    assert client.get("/api/parent/reward-suggestions", headers=family["kid_h"][0]).status_code == 403
    assert client.post("/api/child/reward-suggestions", json={"name": "Pony", "cost": 11}, headers=family["kid_h"][0]).status_code == 422
    assert client.post(approve, json={"cost": 0}, headers=family["parent_h"]).status_code == 422
