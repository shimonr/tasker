from datetime import datetime, timedelta, timezone

import pytest

from app import auth, crud, main, models
from app.timeutil import utcnow
from conftest import login, make_user


def create(client, family, **fields):
    body = {"title": "Chore", "assignee_ids": family["kids"][:1], **fields}
    response = client.post("/api/parent/tasks", json=body, headers=family["parent_h"])
    assert response.status_code == 200, response.text
    return response.json()


def active_child(task):
    return [a["child_id"] for a in task["assignments"] if a["is_active"]]


def child_titles(client, headers):
    return [t["title"] for t in client.get("/api/child/tasks", headers=headers).json()]


# ---------------------------------------------------------------- create / validate


def test_parent_creates_adhoc_task_visible_to_assigned_child(client, family, sent_emails):
    due = "2030-05-01T12:00:00+02:00"
    task = create(client, family, title="Wash dishes", description="After dinner", due_date=due, priority="High")
    assert task["due_date"] in ("2030-05-01T10:00:00Z", "2030-05-01T10:00:00+00:00")  # normalized to UTC
    assert task["occurrences"] == []
    assert child_titles(client, family["kid_h"][0]) == ["Wash dishes"]
    assert child_titles(client, family["kid_h"][1]) == []
    assert sent_emails == [("send_task_assigned", ("ann@example.com", "Ann", "Wash dishes", "Mom", False))]
    assert [c["username"] for c in client.get("/api/parent/children", headers=family["parent_h"]).json()] == ["cat", "ben", "ann"]


@pytest.mark.parametrize(
    "fields, detail",
    [
        ({"task_type": "rotating", "assignee_ids": [1]}, "Rotating tasks require at least 2 assignees"),
        ({"task_type": "recurring"}, "Recurring tasks require a recurrence"),
        ({"assignee_ids": [9999]}, "Tasks can only be assigned to child accounts"),
        ({"assignee_ids": "parent"}, "Tasks can only be assigned to child accounts"),
    ],
)
def test_create_task_validation(client, family, fields, detail):
    if fields.get("assignee_ids") == "parent":
        fields["assignee_ids"] = [family["parent"]]
    response = client.post("/api/parent/tasks", json={"title": "x", **fields}, headers=family["parent_h"])
    assert response.status_code == 400
    assert response.json()["detail"] == detail


def test_create_task_rejects_blank_title_and_unknown_priority(client, family):
    assert client.post("/api/parent/tasks", json={"title": "   "}, headers=family["parent_h"]).status_code == 422
    assert client.post("/api/parent/tasks", json={"title": "x", "priority": "Urgent"}, headers=family["parent_h"]).status_code == 422


def test_recurrence_is_dropped_for_non_recurring_tasks(client, family):
    assert create(client, family, recurrence="daily")["recurrence"] is None


# ---------------------------------------------------------------- listing / ownership


def test_parent_list_filters_and_ownership(client, db, family):
    first = create(client, family, title="A")
    create(client, family, title="B", assignee_ids=[family["kids"][1]])
    client.post(f"/api/tasks/{first['id']}/status", json={"status": "failed"}, headers=family["parent_h"])
    h = family["parent_h"]
    assert [t["title"] for t in client.get("/api/parent/tasks", headers=h).json()] == ["B", "A"]
    assert [t["title"] for t in client.get("/api/parent/tasks?status=failed", headers=h).json()] == ["A"]
    assert len(client.get("/api/parent/tasks?status=bogus", headers=h).json()) == 2
    assert [t["title"] for t in client.get(f"/api/parent/tasks?child_id={family['kids'][1]}", headers=h).json()] == ["B"]

    make_user(db, "dad", models.UserRole.parent)
    other = login(client, "dad")
    assert client.get("/api/parent/tasks", headers=other).json() == []
    for method, path in [
        ("put", f"/api/parent/tasks/{first['id']}"),
        ("delete", f"/api/parent/tasks/{first['id']}"),
        ("get", f"/api/parent/tasks/{first['id']}/log"),
        ("post", f"/api/parent/tasks/{first['id']}/advance"),
        ("get", f"/api/tasks/{first['id']}/occurrences"),
    ]:
        kwargs = {"json": {"title": "hacked"}} if method == "put" else {}
        assert getattr(client, method)(path, headers=other, **kwargs).status_code == 404


def test_children_cannot_see_tasks_not_assigned_to_them(client, family):
    task = create(client, family)
    stranger = family["kid_h"][1]
    assert client.get(f"/api/tasks/{task['id']}/occurrences", headers=stranger).status_code == 404
    assert client.post(f"/api/tasks/{task['id']}/status", json={"status": "in_progress"}, headers=stranger).status_code == 404
    assert client.post(f"/api/child/tasks/{task['id']}/complete", headers=stranger).status_code == 404


def test_history_follows_completion_and_reopening(client, db, family):
    task = create(client, family)
    h = family["parent_h"]
    client.post(f"/api/tasks/{task['id']}/status", json={"status": "in_progress"}, headers=h)  # not a history event
    client.post(f"/api/tasks/{task['id']}/status", json={"status": "completed"}, headers=h)
    client.post(f"/api/tasks/{task['id']}/status", json={"status": "completed"}, headers=h)  # no-op
    client.post(f"/api/tasks/{task['id']}/status", json={"status": "pending"}, headers=h)
    logs = client.get(f"/api/parent/tasks/{task['id']}/log", headers=h).json()
    assert [(log["kind"], log["child_name"], log["occurrence_date"], log["note"]) for log in logs] == [
        ("reset", None, None, None),
        ("completed", None, None, None),
        ("created", None, None, None),
    ]
    assert client.delete(f"/api/parent/tasks/{task['id']}", headers=h).json() == {"message": "Task deleted"}
    assert client.get("/api/parent/tasks", headers=h).json() == []
    assert db.query(models.TaskEvent).count() == 0


# ---------------------------------------------------------------- update


def test_update_task_keeps_progress_of_remaining_children(client, family, sent_emails):
    ann, ben, cat = family["kids"]
    task = create(client, family, assignee_ids=[ann, ben], priority="Low")
    client.post(f"/api/child/tasks/{task['id']}/complete", headers=family["kid_h"][0])
    sent_emails.clear()

    response = client.put(
        f"/api/parent/tasks/{task['id']}",
        json={"title": "Renamed", "priority": "High", "assignee_ids": [ann, cat, cat]},
        headers=family["parent_h"],
    )
    assert response.status_code == 200
    updated = response.json()
    assert updated["title"] == "Renamed"
    assert {a["child_id"]: a["completed"] for a in updated["assignments"]} == {ann: True, cat: False}
    assert sent_emails == [("send_task_assigned", ("cat@example.com", "Cat", "Renamed", "Mom", False))]


def test_update_without_assignees_keeps_them(client, family):
    task = create(client, family)
    updated = client.put(f"/api/parent/tasks/{task['id']}", json={"description": "new"}, headers=family["parent_h"]).json()
    assert [a["child_id"] for a in updated["assignments"]] == family["kids"][:1]


def test_update_validates_merged_task(client, family):
    task = create(client, family)
    h = family["parent_h"]
    assert client.put(f"/api/parent/tasks/{task['id']}", json={"task_type": "rotating"}, headers=h).status_code == 400
    assert client.put(f"/api/parent/tasks/{task['id']}", json={"task_type": "recurring"}, headers=h).status_code == 400
    assert client.put(f"/api/parent/tasks/{task['id']}", json={"assignee_ids": [family["parent"]]}, headers=h).status_code == 400


def test_converting_recurring_task_to_adhoc_removes_open_occurrences(client, family):
    task = create(client, family, task_type="recurring", recurrence="daily", start_date=(utcnow() - timedelta(days=2)).isoformat())
    assert len(task["occurrences"]) == 3
    client.post(f"/api/occurrences/{task['occurrences'][1]['id']}/complete", headers=family["kid_h"][0])
    updated = client.put(f"/api/parent/tasks/{task['id']}", json={"task_type": "adhoc"}, headers=family["parent_h"]).json()
    assert updated["recurrence"] is None
    # Completed history (and the stars it earned) is kept; open occurrences go away.
    assert [o["status"] for o in updated["occurrences"]] == ["completed"]


# ---------------------------------------------------------------- rotating


def test_rotating_task_rotates_through_every_child_in_order(client, family, sent_emails):
    ann, ben, cat = family["kids"]
    task = create(client, family, task_type="rotating", assignee_ids=[ann, ben, cat])
    assert active_child(task) == [ann]
    assert child_titles(client, family["kid_h"][1]) == []

    order = []
    for _ in range(4):
        task = client.post(f"/api/parent/tasks/{task['id']}/advance", headers=family["parent_h"]).json()
        order.append(active_child(task)[0])
    assert order == [ben, cat, ann, ben]
    assert sent_emails[-1] == ("send_task_assigned", ("ben@example.com", "Ben", "Chore", "Mom", True))


def current_task(client, family, task_id):
    return next(t for t in client.get("/api/parent/tasks", headers=family["parent_h"]).json() if t["id"] == task_id)


def test_completing_rotating_task_hands_it_to_next_child(client, family, sent_emails):
    ann, ben, cat = family["kids"]
    task = create(client, family, task_type="rotating", assignee_ids=[ann, ben, cat])
    sent_emails.clear()

    assert client.post(f"/api/child/tasks/{task['id']}/complete", headers=family["kid_h"][1]).status_code == 400
    assert client.post(f"/api/tasks/{task['id']}/status", json={"status": "in_progress"}, headers=family["kid_h"][1]).status_code == 400

    assert client.post(f"/api/child/tasks/{task['id']}/complete", headers=family["kid_h"][0]).status_code == 200
    assert sent_emails == [
        ("send_task_completed", ("parent@example.com", "Mom", "Chore", "Ann")),
        ("send_task_assigned", ("ben@example.com", "Ben", "Chore", "Mom", True)),
    ]
    assert child_titles(client, family["kid_h"][0]) == []
    assert child_titles(client, family["kid_h"][1]) == ["Chore"]


def test_turn_goes_round_the_group_and_the_task_never_finishes(client, family):
    ann, ben, cat = family["kids"]
    task = create(client, family, task_type="rotating", assignee_ids=[ann, ben, cat])
    order = []
    for _ in range(6):  # two full rounds
        listed = current_task(client, family, task["id"])
        [turn] = active_child(listed)
        index = family["kids"].index(turn)
        order.append(turn)
        assert client.post(f"/api/child/tasks/{task['id']}/complete", headers=family["kid_h"][index]).status_code == 200

        after = current_task(client, family, task["id"])
        assert after["status"] == "pending"
        next_index = (index + 1) % 3
        assert active_child(after) == [family["kids"][next_index]]
        assert child_titles(client, family["kid_h"][index]) == []
        assert child_titles(client, family["kid_h"][next_index]) == ["Chore"]

    assert order == [ann, ben, cat, ann, ben, cat]
    # The child who got the turn back starts again: not completed. The others keep their marks.
    assert {a["child_id"]: a["completed"] for a in after["assignments"]} == {ann: False, ben: True, cat: True}


def test_a_turn_stays_with_the_last_child_left(client, family):
    ann, ben = family["kids"][:2]
    task = create(client, family, task_type="rotating", assignee_ids=[ann, ben])
    assert client.delete(f"/api/parent/members/{ben}", headers=family["parent_h"]).status_code == 200

    assert active_child(current_task(client, family, task["id"])) == [ann]
    assert client.post(f"/api/child/tasks/{task['id']}/complete", headers=family["kid_h"][0]).status_code == 200
    listed = current_task(client, family, task["id"])
    assert (listed["status"], active_child(listed)) == ("pending", [ann])
    assert [(a["completed"], a["is_active"]) for a in listed["assignments"]] == [(False, True)]
    assert child_titles(client, family["kid_h"][0]) == ["Chore"]


def test_editing_assignees_keeps_the_turn_with_the_child_who_has_it(client, family):
    ann, ben, cat = family["kids"]
    task = create(client, family, task_type="rotating", assignee_ids=[ann, ben])
    client.post(f"/api/parent/tasks/{task['id']}/advance", headers=family["parent_h"])

    edited = client.put(f"/api/parent/tasks/{task['id']}", json={"assignee_ids": [cat, ben, ann]}, headers=family["parent_h"]).json()

    assert active_child(edited) == [ben]
    assert child_titles(client, family["kid_h"][1]) == ["Chore"]


def test_a_turn_taking_task_cannot_be_marked_finished(client, family):
    ann, ben = family["kids"][:2]
    task = create(client, family, task_type="rotating", assignee_ids=[ann, ben])
    response = client.post(f"/api/tasks/{task['id']}/status", json={"status": "completed"}, headers=family["parent_h"])
    assert response.status_code == 400
    assert active_child(current_task(client, family, task["id"])) == [ann]


def test_removing_the_child_with_the_turn_hands_it_to_the_next_child(client, family):
    ann, ben = family["kids"][:2]
    task = create(client, family, task_type="rotating", assignee_ids=[ann, ben])
    assert client.delete(f"/api/parent/members/{ann}", headers=family["parent_h"]).status_code == 200

    assert active_child(current_task(client, family, task["id"])) == [ben]
    assert child_titles(client, family["kid_h"][1]) == ["Chore"]


def test_startup_gives_a_stuck_turn_back_to_the_first_child(client, db, family, monkeypatch):
    monkeypatch.setattr(auth, "SECRET_KEY", auth.SECRET_KEY)  # startup may replace the signing key
    ann, ben, cat = family["kids"]
    task = create(client, family, task_type="rotating", assignee_ids=[ann, ben, cat])
    # Tasks finished under the old rules: every child is done, nobody holds the turn, the task says completed.
    for assignment in db.query(models.TaskAssignment).filter(models.TaskAssignment.task_id == task["id"]).all():
        assignment.is_active, assignment.completed = False, True
    db.get(models.Task, task["id"]).status = models.TaskStatus.completed
    db.commit()

    main.startup()
    family = {**family, "parent_h": login(client, "parent"), "kid_h": [login(client, name) for name in ("ann", "ben", "cat")]}

    listed = current_task(client, family, task["id"])
    assert (listed["status"], active_child(listed)) == ("pending", [ann])
    assert child_titles(client, family["kid_h"][0]) == ["Chore"]


def test_editing_rotating_assignees_moves_turn_when_active_child_removed(client, family):
    ann, ben, cat = family["kids"]
    task = create(client, family, task_type="rotating", assignee_ids=[ann, ben])
    task = client.put(f"/api/parent/tasks/{task['id']}", json={"assignee_ids": [ben, cat]}, headers=family["parent_h"]).json()
    assert active_child(task) == [ben]
    assert sorted((a["child_id"], a["rotation_order"]) for a in task["assignments"]) == [(ben, 0), (cat, 1)]


def test_advance_rejects_non_rotating_tasks(client, family):
    task = create(client, family)
    response = client.post(f"/api/parent/tasks/{task['id']}/advance", headers=family["parent_h"])
    assert response.status_code == 400


def inbox_kinds(client, headers):
    """(kind, title, body) of every notification in the inbox, newest first."""
    return [(n["kind"], n["title"], n["body"]) for n in client.get("/api/me/notifications", headers=headers).json()]


def turn_states(task):
    """child id -> (is_active, completed), as the parent sees each assignment."""
    return {a["child_id"]: (a["is_active"], a["completed"]) for a in task["assignments"]}


def advance(client, family, task_id):
    response = client.post(f"/api/parent/tasks/{task_id}/advance", headers=family["parent_h"])
    assert response.status_code == 200, response.text
    return response.json()


def test_creating_a_turn_task_gives_the_turn_to_the_first_id_and_tells_only_that_child(client, family, sent_emails):
    ann, ben, cat = family["kids"]
    task = create(client, family, task_type="rotating", assignee_ids=[ben, ann, cat])

    assert turn_states(task) == {ben: (True, False), ann: (False, False), cat: (False, False)}
    assert {a["child_id"]: a["rotation_order"] for a in task["assignments"]} == {ben: 0, ann: 1, cat: 2}
    assert inbox_kinds(client, family["kid_h"][0]) == []
    assert inbox_kinds(client, family["kid_h"][2]) == []
    assert inbox_kinds(client, family["kid_h"][1]) == [("your_turn", "It's your turn! 🔄", "Chore")]
    assert sent_emails == [("send_task_assigned", ("ben@example.com", "Ben", "Chore", "Mom", True))]


def test_advance_right_after_creation_passes_the_turn_on_and_closes_the_starters_part(client, family):
    ann, ben, cat = family["kids"]
    task = create(client, family, task_type="rotating", assignee_ids=[ann, ben, cat])

    advanced = advance(client, family, task["id"])

    assert advanced["status"] == "pending"
    assert turn_states(advanced) == {ann: (False, True), ben: (True, False), cat: (False, False)}
    assert inbox_kinds(client, family["kid_h"][1]) == [("your_turn", "It's your turn! 🔄", "Chore")]
    assert inbox_kinds(client, family["kid_h"][0]) == [("your_turn", "It's your turn! 🔄", "Chore")]
    assert child_titles(client, family["kid_h"][0]) == []
    assert child_titles(client, family["kid_h"][1]) == ["Chore"]


def test_turns_go_two_full_rounds_by_completing_and_by_advancing(client, family):
    kids = family["kids"]
    task = create(client, family, task_type="rotating", assignee_ids=kids)
    turns_given = {kid: 0 for kid in kids}
    turns_given[kids[0]] = 1  # the creation turn
    holder = 0
    for step in ["complete", "advance"] * 3:
        assert active_child(current_task(client, family, task["id"])) == [kids[holder]]
        if step == "complete":
            assert client.post(f"/api/child/tasks/{task['id']}/complete", headers=family["kid_h"][holder]).status_code == 200
        else:
            advance(client, family, task["id"])
        following = (holder + 1) % 3
        turns_given[kids[following]] += 1

        listed = current_task(client, family, task["id"])
        assert listed["status"] == "pending"
        assert active_child(listed) == [kids[following]]
        assert turn_states(listed)[kids[holder]] == (False, True)
        assert turn_states(listed)[kids[following]] == (True, False)
        assert inbox_kinds(client, family["kid_h"][following]).count(("your_turn", "It's your turn! 🔄", "Chore")) == turns_given[kids[following]]
        # The child whose turn just ended is not active any more, so cannot finish the task.
        assert client.post(f"/api/child/tasks/{task['id']}/complete", headers=family["kid_h"][holder]).status_code == 400
        holder = following

    assert turn_states(current_task(client, family, task["id"])) == {kids[0]: (True, False), kids[1]: (False, True), kids[2]: (False, True)}
    assert turns_given == {kids[0]: 3, kids[1]: 2, kids[2]: 2}  # ann: creation, then two more handovers to her


def test_advance_and_completion_keep_working_after_an_approval(client, family):
    ann, ben, cat = family["kids"]
    task = create(client, family, task_type="rotating", assignee_ids=[ann, ben, cat], requires_approval=True)
    assert client.post(f"/api/child/tasks/{task['id']}/complete", headers=family["kid_h"][0]).json()["message"].startswith("Sent")
    approved = client.post(f"/api/parent/tasks/{task['id']}/approve", json={"child_id": ann}, headers=family["parent_h"]).json()
    assert turn_states(approved) == {ann: (False, True), ben: (True, False), cat: (False, False)}

    advanced = advance(client, family, task["id"])

    assert turn_states(advanced) == {ann: (False, True), ben: (False, True), cat: (True, False)}
    assert client.post(f"/api/child/tasks/{task['id']}/complete", headers=family["kid_h"][0]).status_code == 400
    assert client.post(f"/api/child/tasks/{task['id']}/complete", headers=family["kid_h"][2]).json()["message"].startswith("Sent")


def test_a_child_who_is_not_holding_the_turn_cannot_complete_the_task(client, family):
    ann, ben = family["kids"][:2]
    task = create(client, family, task_type="rotating", assignee_ids=[ann, ben])
    assert client.post(f"/api/child/tasks/{task['id']}/complete", headers=family["kid_h"][1]).status_code == 400

    client.post(f"/api/child/tasks/{task['id']}/complete", headers=family["kid_h"][0])
    assert client.post(f"/api/child/tasks/{task['id']}/complete", headers=family["kid_h"][0]).status_code == 400
    assert client.post(f"/api/child/tasks/{task['id']}/complete", headers=family["kid_h"][1]).status_code == 200
    assert child_titles(client, family["kid_h"][0]) == ["Chore"]
    assert child_titles(client, family["kid_h"][1]) == []


# ---------------------------------------------------------------- completing ad-hoc tasks


def test_shared_task_completes_only_when_every_child_is_done(client, family):
    ann, ben, _ = family["kids"]
    task = create(client, family, assignee_ids=[ann, ben], priority="Medium")
    client.post(f"/api/child/tasks/{task['id']}/complete", headers=family["kid_h"][0])
    again = client.post(f"/api/child/tasks/{task['id']}/complete", headers=family["kid_h"][0])
    assert again.json() == {"message": "Task already completed"}
    assert client.get("/api/parent/tasks", headers=family["parent_h"]).json()[0]["status"] == "in_progress"
    client.post(f"/api/child/tasks/{task['id']}/complete", headers=family["kid_h"][1])
    assert client.get("/api/parent/tasks", headers=family["parent_h"]).json()[0]["status"] == "completed"


def test_child_status_rules(client, family):
    task = create(client, family)
    kid = family["kid_h"][0]
    assert client.post(f"/api/tasks/{task['id']}/status", json={"status": "completed"}, headers=kid).status_code == 400
    assert client.post(f"/api/tasks/{task['id']}/status", json={"status": "in_progress"}, headers=kid).status_code == 200
    assert client.get("/api/parent/tasks", headers=family["parent_h"]).json()[0]["status"] == "in_progress"


# ---------------------------------------------------------------- recurring


def test_recurring_task_catches_up_missing_occurrences(client, db, family):
    task = create(client, family, task_type="recurring", recurrence="daily")
    assert len(task["occurrences"]) == 1
    assert client.post(f"/api/child/tasks/{task['id']}/complete", headers=family["kid_h"][0]).status_code == 400

    # Pretend the task started three days ago: the next read fills in the missing days.
    db_task = db.get(models.Task, task["id"])
    db_task.start_date = db_task.start_date - timedelta(days=3)
    db.commit()
    occurrences = client.get(f"/api/tasks/{task['id']}/occurrences", headers=family["kid_h"][0]).json()
    dates = [o["occurrence_date"][:10] for o in occurrences]
    expected = [(utcnow() - timedelta(days=d)).date().isoformat() for d in range(4)]
    assert dates == expected
    assert len(child_titles(client, family["kid_h"][0])) == 1


def test_occurrence_completion_by_child_and_status_by_parent(client, db, family, sent_emails):
    task = create(client, family, task_type="recurring", recurrence="weekly", priority="High")
    occurrence_id = task["occurrences"][0]["id"]
    sent_emails.clear()

    done = client.post(f"/api/occurrences/{occurrence_id}/complete", headers=family["kid_h"][0]).json()
    assert done["status"] == "completed"
    assert done["completed_by"] == family["kids"][0]
    client.post(f"/api/occurrences/{occurrence_id}/complete", headers=family["kid_h"][0])  # already done: no second award
    assert sent_emails == [("send_task_completed", ("parent@example.com", "Mom", "Chore", "Ann"))]
    assert client.get("/api/child/stats", headers=family["kid_h"][0]).json()["stars"] == 3

    h = family["parent_h"]
    reopened = client.put(f"/api/occurrences/{occurrence_id}/status", json={"status": "pending"}, headers=h).json()
    assert (reopened["status"], reopened["completed_at"], reopened["completed_by"]) == ("pending", None, None)
    same = client.put(f"/api/occurrences/{occurrence_id}/status", json={"status": "pending"}, headers=h)
    assert same.status_code == 200
    logs = client.get(f"/api/parent/tasks/{task['id']}/log", headers=h).json()
    day = task["occurrences"][0]["occurrence_date"][:10]
    assert [(log["kind"], log["child_name"], log["occurrence_date"]) for log in logs] == [
        ("reset", None, day),
        ("completed", "Ann", day),
        ("created", None, None),
    ]


def test_occurrence_permissions(client, db, family):
    task = create(client, family, task_type="recurring", recurrence="daily")
    occurrence_id = task["occurrences"][0]["id"]
    assert client.post("/api/occurrences/9999/complete", headers=family["kid_h"][0]).status_code == 404
    assert client.post(f"/api/occurrences/{occurrence_id}/complete", headers=family["kid_h"][1]).status_code == 404
    assert client.put(f"/api/occurrences/{occurrence_id}/status", json={"status": "failed"}, headers=family["kid_h"][0]).status_code == 403
    make_user(db, "dad", models.UserRole.parent)
    other = login(client, "dad")
    assert client.put(f"/api/occurrences/{occurrence_id}/status", json={"status": "failed"}, headers=other).status_code == 404
    assert client.put("/api/occurrences/9999/status", json={"status": "failed"}, headers=other).status_code == 404


@pytest.mark.parametrize(
    "recurrence, start, expected",
    [
        ("daily", datetime(2026, 1, 30, 8, tzinfo=timezone.utc), ["2026-01-30", "2026-01-31", "2026-02-01"]),
        ("weekly", datetime(2026, 1, 1, 8, tzinfo=timezone.utc), ["2026-01-01", "2026-01-08", "2026-01-15"]),
        # The 31st clamps to short months but returns to the 31st afterwards.
        ("monthly", datetime(2026, 1, 31, 8, tzinfo=timezone.utc), ["2026-01-31", "2026-02-28", "2026-03-31"]),
        ("monthly", datetime(2026, 11, 15, 8, tzinfo=timezone.utc), ["2026-11-15", "2026-12-15", "2027-01-15"]),
        ("yearly", datetime(2028, 2, 29, 8, tzinfo=timezone.utc), ["2028-02-29", "2029-02-28", "2030-02-28"]),
    ],
)
def test_recurrence_dates(recurrence, start, expected):
    until = crud._schedule(start, recurrence, 2)
    assert [d.date().isoformat() for d in crud.recurrence_dates(start, recurrence, until)] == expected


def test_recurrence_dates_keep_only_recent_window():
    start = datetime(2020, 1, 1, tzinfo=timezone.utc)
    dates = crud.recurrence_dates(start, "daily", start + timedelta(days=500))
    assert len(dates) == crud.MAX_OCCURRENCES
    assert dates[-1] == start + timedelta(days=500)


def test_changing_schedule_regenerates_open_occurrences(client, family):
    start = (utcnow() - timedelta(days=13)).isoformat()
    task = create(client, family, task_type="recurring", recurrence="daily", start_date=start)
    assert len(task["occurrences"]) == 14
    updated = client.put(f"/api/parent/tasks/{task['id']}", json={"recurrence": "weekly"}, headers=family["parent_h"]).json()
    assert updated["recurrence"] == "weekly"
    assert len(updated["occurrences"]) == 2


def test_monthly_task_starting_on_31st_can_be_created(client, family):
    task = create(client, family, task_type="recurring", recurrence="monthly", start_date="2026-01-31T10:00:00Z")
    assert task["occurrences"][-1]["occurrence_date"].startswith("2026-01-31")


# ---------------------------------------------------------------- stars, streaks, stats


def core(stats: dict) -> dict:
    """The star, count and streak fields (badges and balances are covered elsewhere)."""
    return {k: stats[k] for k in ("stars", "completed_count", "streak_days")}


def test_child_stats_stars_and_streak(client, db, family):
    ann = family["kids"][0]
    assert core(client.get("/api/child/stats", headers=family["kid_h"][0]).json()) == {"stars": 0, "completed_count": 0, "streak_days": 0}
    now = utcnow()
    for days_ago, stars in [(1, 2), (2, 1), (4, 3)]:
        db.add(models.CompletionEvent(child_id=ann, task_title="old", stars=stars, completed_at=now - timedelta(days=days_ago)))
    db.commit()
    # Nothing today yet: yesterday's streak still counts.
    assert core(client.get("/api/child/stats", headers=family["kid_h"][0]).json()) == {"stars": 6, "completed_count": 3, "streak_days": 2}

    task = create(client, family, priority="Low")
    client.post(f"/api/child/tasks/{task['id']}/complete", headers=family["kid_h"][0])
    assert core(client.get("/api/child/stats", headers=family["kid_h"][0]).json()) == {"stars": 7, "completed_count": 4, "streak_days": 3}


def test_parent_stats_counts_and_leaderboard(client, family):
    ann, ben, _ = family["kids"]
    done = create(client, family, priority="High")
    create(client, family, assignee_ids=[ben])
    failed = create(client, family, assignee_ids=[ben])
    client.post(f"/api/child/tasks/{done['id']}/complete", headers=family["kid_h"][0])
    client.post(f"/api/tasks/{failed['id']}/status", json={"status": "failed"}, headers=family["parent_h"])

    stats = client.get("/api/parent/tasks/stats", headers=family["parent_h"]).json()
    assert {k: v for k, v in stats.items() if k != "children"} == {
        "total_tasks": 3,
        "completed_tasks": 1,
        "pending_tasks": 1,
        "in_progress_tasks": 0,
        "failed_tasks": 1,
    }
    assert core(stats["children"][0]) == {"stars": 3, "completed_count": 1, "streak_days": 1}
    assert stats["children"][0]["child_id"] == ann and stats["children"][0]["name"] == "Ann"
    assert len(stats["children"]) == 3


def test_parent_stats_use_current_occurrence_for_recurring_tasks(client, family):
    daily = create(client, family, task_type="recurring", recurrence="daily")
    create(client, family, task_type="recurring", recurrence="weekly", start_date=(utcnow() + timedelta(days=3)).isoformat())
    client.post(f"/api/occurrences/{daily['occurrences'][0]['id']}/complete", headers=family["kid_h"][0])
    stats = client.get("/api/parent/tasks/stats", headers=family["parent_h"]).json()
    # Today's chore is done; the not-yet-started one is still to do.
    assert (stats["completed_tasks"], stats["pending_tasks"]) == (1, 1)
