from app import models, push
from conftest import login, make_user

STARTER_MISSIONS = ["Take out the garbage", "Unload the dishwasher", "Do homework", "Clean room", "Clean toilets", "Vacuum", "Water plants"]


def suggest(client, headers, title="Wash the car", description=None):
    response = client.post("/api/child/suggestions", json={"title": title, "description": description}, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def test_the_task_bank_offers_the_starter_missions_to_parents_only(client, family):
    assert client.get("/api/parent/task-bank", headers=family["parent_h"]).json() == STARTER_MISSIONS
    assert client.get("/api/parent/task-bank", headers=family["kid_h"][0]).status_code == 403


def test_a_kid_suggests_a_mission_and_the_parent_is_pinged(client, family, monkeypatch):
    calls = []
    monkeypatch.setattr(push, "notify", lambda *args: calls.append(args))

    idea = suggest(client, family["kid_h"][0], description="Outside too")

    assert idea["title"] == "Wash the car" and idea["description"] == "Outside too" and idea["child_name"] == "Ann"
    assert calls == [(family["parent"], "New idea! 💡", "Ann suggested: Wash the car", "/parent")]
    assert [s["id"] for s in client.get("/api/parent/suggestions", headers=family["parent_h"]).json()] == [idea["id"]]


def test_approving_an_idea_creates_a_mission_for_the_kid(client, family):
    idea = suggest(client, family["kid_h"][0])

    task = client.post(f"/api/parent/suggestions/{idea['id']}/approve", headers=family["parent_h"]).json()

    assert task["title"] == "Wash the car" and task["priority"] == "Medium"
    assert [a["child_id"] for a in task["assignments"]] == [family["kids"][0]]
    assert client.get("/api/parent/suggestions", headers=family["parent_h"]).json() == []
    assert "Wash the car" in [t["title"] for t in client.get("/api/child/tasks", headers=family["kid_h"][0]).json()]


def test_declining_an_idea_removes_it_without_creating_a_mission(client, family):
    idea = suggest(client, family["kid_h"][0])

    response = client.post(f"/api/parent/suggestions/{idea['id']}/decline", headers=family["parent_h"])

    assert response.json() == {"message": "Idea declined."}
    assert client.get("/api/parent/suggestions", headers=family["parent_h"]).json() == []
    assert "Wash the car" not in [t["title"] for t in client.get("/api/parent/tasks", headers=family["parent_h"]).json()]


def test_ideas_stay_inside_their_family_and_roles_are_enforced(client, family, db):
    make_user(db, "other", models.UserRole.parent)
    other_h = login(client, "other")
    idea = suggest(client, family["kid_h"][0])
    approve, decline = f"/api/parent/suggestions/{idea['id']}/approve", f"/api/parent/suggestions/{idea['id']}/decline"

    assert client.post(approve, headers=other_h).status_code == 404
    assert client.post(decline, headers=other_h).status_code == 404
    assert client.post("/api/parent/suggestions/9999/approve", headers=family["parent_h"]).status_code == 404
    assert client.get("/api/parent/suggestions", headers=other_h).json() == []
    assert client.post("/api/child/suggestions", json={"title": "Sneaky"}, headers=family["parent_h"]).status_code == 403
    assert client.get("/api/parent/suggestions", headers=family["kid_h"][0]).status_code == 403
    assert client.post("/api/child/suggestions", json={"title": ""}, headers=family["kid_h"][0]).status_code == 422
