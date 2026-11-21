from app import models
from conftest import login, make_user


def create(client, family, **fields):
    body = {"title": "Chore", "assignee_ids": family["kids"][:1], **fields}
    response = client.post("/api/parent/tasks", json=body, headers=family["parent_h"])
    assert response.status_code == 200, response.text
    return response.json()


def history(client, family, task_id):
    response = client.get(f"/api/parent/tasks/{task_id}/log", headers=family["parent_h"])
    assert response.status_code == 200, response.text
    return response.json()


def summary(logs):
    return [(log["kind"], log["child_name"], log["occurrence_date"], log["note"]) for log in logs]


def test_history_entries_have_the_agreed_shape(client, family):
    task = create(client, family)
    [entry] = history(client, family, task["id"])
    assert set(entry) == {"id", "at", "kind", "child_name", "occurrence_date", "note"}
    assert entry["at"].endswith(("Z", "+00:00"))
    assert entry["kind"] == "created" and entry["child_name"] is None


def test_creation_and_edits_are_recorded(client, family):
    task = create(client, family)
    client.put(f"/api/parent/tasks/{task['id']}", json={"title": "Dishes"}, headers=family["parent_h"])

    assert summary(history(client, family, task["id"])) == [
        ("edited", None, None, None),
        ("created", None, None, None),
    ]


def test_each_completion_is_recorded_for_the_child_who_did_it(client, family):
    ann, ben = family["kids"][:2]
    task = create(client, family, assignee_ids=[ann, ben])
    client.post(f"/api/child/tasks/{task['id']}/complete", headers=family["kid_h"][0])
    client.post(f"/api/child/tasks/{task['id']}/complete", headers=family["kid_h"][1])

    assert summary(history(client, family, task["id"]))[:2] == [
        ("completed", "Ben", None, None),
        ("completed", "Ann", None, None),
    ]


def test_approval_request_decline_and_approval_are_recorded(client, family):
    task = create(client, family, requires_approval=True)
    client.post(f"/api/child/tasks/{task['id']}/complete", headers=family["kid_h"][0])
    client.post(f"/api/parent/tasks/{task['id']}/reject", json={"child_id": family["kids"][0]}, headers=family["parent_h"])
    client.post(f"/api/child/tasks/{task['id']}/complete", headers=family["kid_h"][0])
    client.post(f"/api/parent/tasks/{task['id']}/approve", json={"child_id": family["kids"][0]}, headers=family["parent_h"])

    assert summary(history(client, family, task["id"])) == [
        ("approved", "Ann", None, None),
        ("approval_requested", "Ann", None, None),
        ("declined", "Ann", None, None),
        ("approval_requested", "Ann", None, None),
        ("created", None, None, None),
    ]


def test_turn_handoffs_name_the_next_child(client, family):
    ann, ben, cat = family["kids"]
    task = create(client, family, task_type="rotating", assignee_ids=[ann, ben, cat])
    client.post(f"/api/child/tasks/{task['id']}/complete", headers=family["kid_h"][0])
    client.post(f"/api/parent/tasks/{task['id']}/advance", headers=family["parent_h"])

    assert summary(history(client, family, task["id"])) == [
        ("turn_passed", "Ben", None, "Cat's turn now"),
        ("turn_passed", "Ann", None, "Ben's turn now"),
        ("completed", "Ann", None, None),
        ("created", None, None, None),
    ]


def test_approved_turns_are_recorded_as_approvals_and_handoffs(client, family):
    ann, ben = family["kids"][:2]
    task = create(client, family, task_type="rotating", assignee_ids=[ann, ben], requires_approval=True)
    client.post(f"/api/child/tasks/{task['id']}/complete", headers=family["kid_h"][0])
    client.post(f"/api/parent/tasks/{task['id']}/approve", json={"child_id": ann}, headers=family["parent_h"])

    assert summary(history(client, family, task["id"]))[:3] == [
        ("turn_passed", "Ann", None, "Ben's turn now"),
        ("approved", "Ann", None, None),
        ("approval_requested", "Ann", None, None),
    ]


def test_recurring_occurrences_carry_their_date(client, family):
    task = create(client, family, task_type="recurring", recurrence="daily", requires_approval=True)
    day = task["occurrences"][0]["occurrence_date"][:10]
    occurrence_id = task["occurrences"][0]["id"]
    client.post(f"/api/occurrences/{occurrence_id}/complete", headers=family["kid_h"][0])
    client.post(f"/api/parent/occurrences/{occurrence_id}/reject", headers=family["parent_h"])
    client.post(f"/api/occurrences/{occurrence_id}/complete", headers=family["kid_h"][0])
    client.post(f"/api/parent/occurrences/{occurrence_id}/approve", headers=family["parent_h"])

    assert summary(history(client, family, task["id"])) == [
        ("approved", "Ann", day, None),
        ("approval_requested", "Ann", day, None),
        ("declined", "Ann", day, None),
        ("approval_requested", "Ann", day, None),
        ("created", None, None, None),
    ]


def test_a_parent_marking_an_occurrence_done_and_reopening_it(client, family):
    task = create(client, family, task_type="recurring", recurrence="daily")
    day = task["occurrences"][0]["occurrence_date"][:10]
    occurrence_id = task["occurrences"][0]["id"]
    client.put(f"/api/occurrences/{occurrence_id}/status", json={"status": "completed"}, headers=family["parent_h"])
    client.put(f"/api/occurrences/{occurrence_id}/status", json={"status": "pending"}, headers=family["parent_h"])
    client.put(f"/api/occurrences/{occurrence_id}/status", json={"status": "in_progress"}, headers=family["parent_h"])  # not an event

    assert summary(history(client, family, task["id"])) == [
        ("reset", None, day, None),
        ("completed", None, day, None),
        ("created", None, None, None),
    ]


def test_a_child_completing_a_recurring_occurrence_is_recorded_with_its_date(client, family):
    task = create(client, family, task_type="recurring", recurrence="daily")
    day = task["occurrences"][0]["occurrence_date"][:10]
    client.post(f"/api/occurrences/{task['occurrences'][0]['id']}/complete", headers=family["kid_h"][0])
    client.post(f"/api/occurrences/{task['occurrences'][0]['id']}/complete", headers=family["kid_h"][0])  # already done

    assert summary(history(client, family, task["id"])) == [
        ("completed", "Ann", day, None),
        ("created", None, None, None),
    ]


def test_history_is_newest_first_and_only_for_the_family(client, db, family):
    task = create(client, family)
    client.post(f"/api/tasks/{task['id']}/status", json={"status": "completed"}, headers=family["parent_h"])
    entries = history(client, family, task["id"])
    assert [entry["id"] for entry in entries] == sorted((entry["id"] for entry in entries), reverse=True)

    make_user(db, "lee", models.UserRole.parent)
    assert client.get(f"/api/parent/tasks/{task['id']}/log", headers=login(client, "lee")).status_code == 404
    assert client.get(f"/api/parent/tasks/{task['id']}/log", headers=family["kid_h"][0]).status_code == 403


def test_history_keeps_the_line_but_not_the_name_of_a_kid_who_left(client, family):
    task = create(client, family)
    client.post(f"/api/child/tasks/{task['id']}/complete", headers=family["kid_h"][0])
    assert client.delete(f"/api/parent/members/{family['kids'][0]}", headers=family["parent_h"]).status_code == 200

    assert summary(history(client, family, task["id"])) == [
        ("completed", None, None, None),
        ("created", None, None, None),
    ]
