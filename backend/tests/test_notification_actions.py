from datetime import timedelta

import pytest

from app import models
from app.timeutil import utcnow
from conftest import login, make_user
from test_notifications import add_dad, approval_task, create, give_stars, inbox


def action(client, headers, note, name):
    return client.post(f"/api/me/notifications/{note['id']}/action", json={"action": name}, headers=headers)


def note_of(client, headers, kind, archived=False, index=0):
    return [n for n in inbox(client, headers, archived) if n["kind"] == kind][index]


def ask_for_approval(client, family, child=0, **fields):
    task = approval_task(client, family, **{"assignee_ids": [family["kids"][child]], **fields})
    client.post(f"/api/child/tasks/{task['id']}/complete", headers=family["kid_h"][child])
    return task


@pytest.fixture()
def reward_request(client, db, family):
    give_stars(db, family["kids"][0], 3)
    reward = client.post("/api/parent/rewards", json={"name": "Movie", "cost": 1}, headers=family["parent_h"]).json()
    redemption = client.post(f"/api/child/rewards/{reward['id']}/redeem", headers=family["kid_h"][0]).json()
    return redemption


# ---------------------------------------------------------------- approvals


def test_a_pending_approval_offers_approve_and_decline(client, family):
    ask_for_approval(client, family)

    assert note_of(client, family["parent_h"], "approval_request")["actions"] == ["approve", "decline"]


def test_approving_from_the_notification_does_what_the_approve_endpoint_does(client, family):
    task = ask_for_approval(client, family)
    note = note_of(client, family["parent_h"], "approval_request")

    response = action(client, family["parent_h"], note, "approve")

    assert response.status_code == 200, response.text
    assert set(response.json()) == {"message"}
    assert client.get("/api/child/stats", headers=family["kid_h"][0]).json()["stars"] == 1
    [approved] = [n for n in inbox(client, family["kid_h"][0]) if n["kind"] == "approved"]
    assert (approved["body"], approved["task_id"]) == ("Mom approved Chore", task["id"])
    assert [n["id"] for n in inbox(client, family["parent_h"], archived=True) if n["kind"] == "approval_request"] == [note["id"]]
    assert not [n for n in inbox(client, family["parent_h"]) if n["kind"] == "approval_request"]
    assert client.get("/api/child/tasks", headers=family["kid_h"][0]).json()[0]["status"] == "completed"


def test_declining_from_the_notification_sends_the_mission_back(client, family):
    task = ask_for_approval(client, family)
    note = note_of(client, family["parent_h"], "approval_request")

    assert action(client, family["parent_h"], note, "decline").status_code == 200

    [declined] = [n for n in inbox(client, family["kid_h"][0]) if n["kind"] == "declined"]
    assert (declined["title"], declined["task_id"]) == ("Mission sent back", task["id"])
    assignment = client.get("/api/child/tasks", headers=family["kid_h"][0]).json()[0]["assignments"][0]
    assert assignment["awaiting_approval"] is False and assignment["completed"] is False
    assert client.get("/api/child/stats", headers=family["kid_h"][0]).json()["stars"] == 0
    assert note_of(client, family["parent_h"], "approval_request", archived=True)["actions"] == []


def test_a_second_action_is_a_409_and_the_notification_stays_archived(client, family):
    ask_for_approval(client, family)
    note = note_of(client, family["parent_h"], "approval_request")
    action(client, family["parent_h"], note, "approve")

    again = action(client, family["parent_h"], note, "decline")

    assert (again.status_code, again.json()["detail"]) == (409, "Already handled.")
    assert client.get("/api/child/stats", headers=family["kid_h"][0]).json()["stars"] == 1


def test_a_request_handled_elsewhere_is_409_actionless_and_gets_archived(client, family):
    task = ask_for_approval(client, family)
    note = note_of(client, family["parent_h"], "approval_request")
    client.post(f"/api/parent/tasks/{task['id']}/approve", json={"child_id": family["kids"][0]}, headers=family["parent_h"])

    assert note_of(client, family["parent_h"], "approval_request")["actions"] == []
    response = action(client, family["parent_h"], note, "approve")

    assert (response.status_code, response.json()["detail"]) == (409, "Already handled.")
    assert note_of(client, family["parent_h"], "approval_request", archived=True)["id"] == note["id"]
    assert client.get("/api/child/stats", headers=family["kid_h"][0]).json()["stars"] == 1  # no second award


def test_the_other_parents_copy_loses_its_actions_once_one_parent_decides(client, db, family):
    dad_h = add_dad(client, db, family)
    ask_for_approval(client, family)
    mom_note, dad_note = (note_of(client, h, "approval_request") for h in (family["parent_h"], dad_h))

    action(client, family["parent_h"], mom_note, "approve")

    assert note_of(client, dad_h, "approval_request")["actions"] == []
    assert action(client, dad_h, dad_note, "decline").status_code == 409


def test_an_approval_for_a_deleted_mission_has_no_actions(client, family):
    task = ask_for_approval(client, family)
    note = note_of(client, family["parent_h"], "approval_request")
    client.delete(f"/api/parent/tasks/{task['id']}", headers=family["parent_h"])

    assert note_of(client, family["parent_h"], "approval_request")["actions"] == []
    assert action(client, family["parent_h"], note, "approve").status_code == 409


def test_a_repeating_mission_is_approved_for_the_occurrence_the_note_is_about(client, family):
    start = (utcnow() - timedelta(days=2)).isoformat()
    task = ask_for_approval(client, family, task_type="recurring", recurrence="daily", start_date=start)
    occurrences = client.get(f"/api/tasks/{task['id']}/occurrences", headers=family["kid_h"][0]).json()
    assert len(occurrences) == 3
    oldest, newest = occurrences[-1], occurrences[0]
    for occurrence in (oldest, newest):
        client.post(f"/api/occurrences/{occurrence['id']}/complete", headers=family["kid_h"][0])
    notes = [n for n in inbox(client, family["parent_h"]) if n["kind"] == "approval_request"]
    assert len(notes) == 2 and all(n["actions"] == ["approve", "decline"] for n in notes)
    first_note = notes[1]  # the older note belongs to the oldest occurrence

    assert action(client, family["parent_h"], first_note, "approve").status_code == 200

    state = {o["id"]: o for o in client.get(f"/api/tasks/{task['id']}/occurrences", headers=family["kid_h"][0]).json()}
    assert (state[oldest["id"]]["status"], state[oldest["id"]]["awaiting_approval"]) == ("completed", False)
    assert (state[newest["id"]]["status"], state[newest["id"]]["awaiting_approval"]) == ("pending", True)
    remaining = [n for n in inbox(client, family["parent_h"]) if n["kind"] == "approval_request"]
    assert [n["actions"] for n in remaining] == [["approve", "decline"]]

    assert action(client, family["parent_h"], remaining[0], "decline").status_code == 200
    state = {o["id"]: o for o in client.get(f"/api/tasks/{task['id']}/occurrences", headers=family["kid_h"][0]).json()}
    assert (state[newest["id"]]["status"], state[newest["id"]]["awaiting_approval"]) == ("pending", False)
    assert [n["kind"] for n in inbox(client, family["kid_h"][0])[:2]] == ["declined", "approved"]


def test_approving_from_the_notification_still_passes_the_turn_and_reports_the_allowance(client, family):
    client.put(f"/api/parent/children/{family['kids'][0]}/allowance", json={"target": 1, "period": "week"}, headers=family["parent_h"])
    task = ask_for_approval(client, family, task_type="rotating", assignee_ids=family["kids"][:2])
    note = note_of(client, family["parent_h"], "approval_request")

    assert action(client, family["parent_h"], note, "approve").status_code == 200

    assert [n["kind"] for n in inbox(client, family["kid_h"][1])] == ["your_turn"]
    assert "allowance_earned" in [n["kind"] for n in inbox(client, family["kid_h"][0])]
    assert task["id"] == note["task_id"]


def test_the_approve_email_flow_is_unchanged(client, family, sent_emails):
    client.put(f"/api/parent/children/{family['kids'][0]}/allowance", json={"target": 1, "period": "week"}, headers=family["parent_h"])
    ask_for_approval(client, family)
    sent_emails.clear()

    action(client, family["parent_h"], note_of(client, family["parent_h"], "approval_request"), "approve")

    assert [name for name, _ in sent_emails] == ["send_allowance_earned"]


# ---------------------------------------------------------------- rewards


def test_a_requested_reward_offers_fulfill_and_fulfilling_tells_the_kid(client, family, reward_request):
    note = note_of(client, family["parent_h"], "reward_request")
    assert note["actions"] == ["fulfill"]

    response = action(client, family["parent_h"], note, "fulfill")

    assert response.status_code == 200, response.text
    assert set(response.json()) == {"message"}
    [mine] = client.get("/api/child/redemptions", headers=family["kid_h"][0]).json()
    assert (mine["status"], mine["fulfilled_at"] is not None) == ("fulfilled", True)
    [decision] = [n for n in inbox(client, family["kid_h"][0]) if n["kind"] == "reward_decision"]
    assert (decision["title"], decision["body"]) == ("Reward ready! 🎉", "Movie is all set. Enjoy!")
    assert (note["target"], decision["target"]) == ("requests", f"reward:{reward_request['reward_id']}")
    assert note_of(client, family["parent_h"], "reward_request", archived=True)["actions"] == []


def test_a_reward_cannot_be_fulfilled_twice_from_notifications(client, db, family, reward_request):
    dad_h = add_dad(client, db, family)
    client.post(f"/api/child/rewards/{reward_request['reward_id']}/redeem", headers=family["kid_h"][0])  # dad hears about this one
    mom_note, dad_note = (note_of(client, h, "reward_request") for h in (family["parent_h"], dad_h))
    action(client, family["parent_h"], mom_note, "fulfill")

    assert note_of(client, dad_h, "reward_request")["actions"] == []
    again = action(client, dad_h, dad_note, "fulfill")

    assert (again.status_code, again.json()["detail"]) == (409, "Already handled.")
    assert len([n for n in inbox(client, family["kid_h"][0]) if n["kind"] == "reward_decision"]) == 1
    assert note_of(client, dad_h, "reward_request", archived=True)["id"] == dad_note["id"]


def test_a_reward_fulfilled_on_the_requests_page_clears_the_actions(client, family, reward_request):
    client.post(f"/api/parent/redemptions/{reward_request['id']}/fulfill", headers=family["parent_h"])

    assert note_of(client, family["parent_h"], "reward_request")["actions"] == []


def test_a_reward_request_without_a_redemption_has_no_actions(client, db, family):
    db.add(models.Notification(recipient_id=family["parent"], kind="reward_request", title="Old", body="Old request"))
    db.commit()

    [note] = inbox(client, family["parent_h"])
    assert note["actions"] == []
    assert action(client, family["parent_h"], note, "fulfill").status_code == 409


# ---------------------------------------------------------------- who and what


def test_a_child_cannot_use_the_action_endpoint(client, family):
    ann_h = family["kid_h"][0]
    note = create_kid_note(client, family)

    for name in ("approve", "decline", "fulfill"):
        assert action(client, ann_h, note, name).status_code == 403
    assert client.post(f"/api/me/notifications/{note['id']}/action", json={"action": "approve"}).status_code == 401


def create_kid_note(client, family):
    create(client, family)
    return inbox(client, family["kid_h"][0])[0]


def test_only_the_owner_of_a_notification_can_act_on_it(client, db, family):
    ask_for_approval(client, family)
    note = note_of(client, family["parent_h"], "approval_request")
    make_user(db, "other", models.UserRole.parent)

    assert action(client, login(client, "other"), note, "approve").status_code == 404
    assert client.post("/api/me/notifications/99999/action", json={"action": "approve"}, headers=family["parent_h"]).status_code == 404
    client.post(f"/api/me/notifications/{note['id']}/dismiss", headers=family["parent_h"])
    assert action(client, family["parent_h"], note, "approve").status_code == 404
    assert client.get("/api/child/stats", headers=family["kid_h"][0]).json()["stars"] == 0


@pytest.mark.parametrize(
    "kind, name",
    [("approval_request", "fulfill"), ("reward_request", "approve"), ("reward_request", "decline"), ("announcement", "approve"), ("mission_done", "fulfill"), ("reply", "decline")],
)
def test_an_action_that_does_not_fit_the_kind_is_a_400(client, db, family, kind, name):
    db.add(models.Notification(recipient_id=family["parent"], kind=kind, title="Hi", body="There"))
    db.commit()
    [note] = inbox(client, family["parent_h"])

    response = action(client, family["parent_h"], note, name)

    assert response.status_code == 400
    assert [n["id"] for n in inbox(client, family["parent_h"])] == [note["id"]]  # not archived


def test_an_unknown_action_is_a_422(client, family):
    ask_for_approval(client, family)
    note = note_of(client, family["parent_h"], "approval_request")

    assert action(client, family["parent_h"], note, "burn").status_code == 422
    assert note_of(client, family["parent_h"], "approval_request")["actions"] == ["approve", "decline"]


def test_other_kinds_never_have_actions(client, family):
    create(client, family)
    client.post("/api/child/suggestions", json={"title": "Wash the car"}, headers=family["kid_h"][1])

    assert [n["actions"] for n in inbox(client, family["parent_h"]) + inbox(client, family["kid_h"][0])] == [[], []]
