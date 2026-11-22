import pytest

from app import models
from app.timeutil import utcnow
from conftest import login, make_user


def create(client, family, **fields):
    body = {"title": "Chore", "assignee_ids": family["kids"][:1], **fields}
    response = client.post("/api/parent/tasks", json=body, headers=family["parent_h"])
    assert response.status_code == 200, response.text
    return response.json()


def inbox(client, headers, archived=False):
    response = client.get("/api/me/notifications", params={"archived": archived}, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def kinds(client, headers, archived=False):
    return [(n["kind"], n["title"], n["body"]) for n in inbox(client, headers, archived)]


def add_dad(client, db, family):
    """A second parent in the family, and their headers."""
    make_user(db, "dad", models.UserRole.parent, full_name="Dad", family_id=family["family_id"])
    return login(client, "dad")


def give_stars(db, child_id, count):
    for _ in range(count):
        db.add(models.CompletionEvent(child_id=child_id, task_title="chore", stars=1, completed_at=utcnow()))
    db.commit()


def make_coins_reach_target(client, family):
    client.put(f"/api/parent/children/{family['kids'][0]}/allowance", json={"target": 2, "period": "week"}, headers=family["parent_h"])
    client.post(f"/api/parent/children/{family['kids'][0]}/coin-changes", json={"kind": "good", "amount": 2, "reason": "Tidy"}, headers=family["parent_h"])


def approval_task(client, family, **fields):
    task = create(client, family, requires_approval=True, **fields)
    return task


# ---------------------------------------------------------------- what gets sent


def test_assigning_a_mission_tells_the_kid_who_gave_it(client, family):
    task = create(client, family)

    [note] = inbox(client, family["kid_h"][0])
    assert set(note) == {"id", "kind", "title", "body", "created_at", "from_name", "task_id", "reward_id", "archived", "can_reply", "quote", "target"}
    assert {k: note[k] for k in ("kind", "title", "body", "from_name", "task_id", "reward_id", "archived", "can_reply", "quote", "target")} == {
        "kind": "mission_assigned",
        "title": "New mission 🎯",
        "body": "Mom gave you: Chore",
        "from_name": "Mom",
        "task_id": task["id"],
        "reward_id": None,
        "archived": False,
        "can_reply": True,
        "quote": None,
        "target": f"task:{task['id']}",
    }
    assert inbox(client, family["kid_h"][1]) == []


def test_turns_tell_the_child_whose_turn_it_is(client, family):
    ann, ben = family["kids"][:2]
    task = create(client, family, task_type="rotating", assignee_ids=[ann, ben])
    assert kinds(client, family["kid_h"][0]) == [("your_turn", "It's your turn! 🔄", "Chore")]
    assert inbox(client, family["kid_h"][1]) == []

    client.post(f"/api/child/tasks/{task['id']}/complete", headers=family["kid_h"][0])
    assert kinds(client, family["kid_h"][1]) == [("your_turn", "It's your turn! 🔄", "Chore")]
    assert len(inbox(client, family["kid_h"][0])) == 1  # ann's own turn is not repeated

    client.post(f"/api/parent/tasks/{task['id']}/advance", headers=family["parent_h"])
    assert [n["kind"] for n in inbox(client, family["kid_h"][0])] == ["your_turn", "your_turn"]


def test_a_completed_mission_tells_every_parent_of_the_family(client, db, family):
    dad = add_dad(client, db, family)
    task = create(client, family)
    client.post(f"/api/child/tasks/{task['id']}/complete", headers=family["kid_h"][0])
    client.post(f"/api/child/tasks/{task['id']}/complete", headers=family["kid_h"][0])  # already done: no second one

    for headers in (family["parent_h"], dad):
        [note] = inbox(client, headers)
        assert (note["kind"], note["title"], note["body"], note["from_name"], note["task_id"]) == (
            "mission_done",
            "Mission done 🎉",
            "Ann finished Chore",
            "Ann",
            task["id"],
        )


def test_an_occurrence_completed_by_a_kid_tells_the_parents_once(client, family):
    task = create(client, family, task_type="recurring", recurrence="daily")
    occurrence_id = task["occurrences"][0]["id"]
    client.post(f"/api/occurrences/{occurrence_id}/complete", headers=family["kid_h"][0])
    client.post(f"/api/occurrences/{occurrence_id}/complete", headers=family["kid_h"][0])
    assert kinds(client, family["parent_h"]) == [("mission_done", "Mission done 🎉", "Ann finished Chore")]


def test_approval_requests_go_to_every_parent_each_time_the_kid_asks(client, db, family):
    dad = add_dad(client, db, family)
    task = approval_task(client, family)
    client.post(f"/api/child/tasks/{task['id']}/complete", headers=family["kid_h"][0])
    client.post(f"/api/child/tasks/{task['id']}/complete", headers=family["kid_h"][0])  # still waiting: no second one

    for headers in (family["parent_h"], dad):
        assert kinds(client, headers) == [("approval_request", "Approval needed 👀", "Ann finished Chore")]


def test_approving_and_declining_tell_the_kid_once_each(client, family):
    task = approval_task(client, family)
    client.post(f"/api/child/tasks/{task['id']}/complete", headers=family["kid_h"][0])
    client.post(f"/api/parent/tasks/{task['id']}/reject", json={"child_id": family["kids"][0]}, headers=family["parent_h"])
    client.post(f"/api/child/tasks/{task['id']}/complete", headers=family["kid_h"][0])
    client.post(f"/api/parent/tasks/{task['id']}/approve", json={"child_id": family["kids"][0]}, headers=family["parent_h"])
    assert client.post(f"/api/parent/tasks/{task['id']}/approve", json={"child_id": family["kids"][0]}, headers=family["parent_h"]).status_code == 400

    assert kinds(client, family["kid_h"][0])[:3] == [
        ("approved", "Approved! ✅", "Mom approved Chore"),
        ("declined", "Mission sent back", "Mom asked you to try Chore again."),
        ("mission_assigned", "New mission 🎯", "Mom gave you: Chore"),
    ]


def test_occurrence_approvals_and_declines_tell_the_kid(client, family):
    task = create(client, family, task_type="recurring", recurrence="daily", requires_approval=True)
    occurrence_id = task["occurrences"][0]["id"]
    client.post(f"/api/occurrences/{occurrence_id}/complete", headers=family["kid_h"][0])
    client.post(f"/api/parent/occurrences/{occurrence_id}/reject", headers=family["parent_h"])
    assert client.post(f"/api/parent/occurrences/{occurrence_id}/reject", headers=family["parent_h"]).status_code == 400
    client.post(f"/api/occurrences/{occurrence_id}/complete", headers=family["kid_h"][0])
    client.post(f"/api/parent/occurrences/{occurrence_id}/approve", headers=family["parent_h"])

    assert kinds(client, family["kid_h"][0])[:2] == [
        ("approved", "Approved! ✅", "Mom approved Chore"),
        ("declined", "Mission sent back", "Mom asked you to try Chore again."),
    ]
    assert [n["kind"] for n in inbox(client, family["parent_h"])] == ["approval_request", "approval_request"]


def test_ideas_from_kids_tell_every_parent(client, db, family):
    dad = add_dad(client, db, family)
    client.post("/api/child/suggestions", json={"title": "Wash the car"}, headers=family["kid_h"][0])
    client.post("/api/child/reward-suggestions", json={"name": "Skate park", "emoji": "🛹", "cost": 3}, headers=family["kid_h"][0])

    for headers in (family["parent_h"], dad):
        assert kinds(client, headers) == [
            ("reward_idea", "New reward idea! 🎁", "Ann wants: Skate park"),
            ("mission_idea", "New idea! 💡", "Ann suggested: Wash the car"),
        ]


def test_redeeming_tells_the_parents_and_fulfilling_tells_the_kid_once(client, db, family):
    dad = add_dad(client, db, family)
    give_stars(db, family["kids"][0], 5)
    reward = client.post("/api/parent/rewards", json={"name": "Movie", "cost": 2}, headers=family["parent_h"]).json()
    redemption = client.post(f"/api/child/rewards/{reward['id']}/redeem", headers=family["kid_h"][0]).json()

    for headers in (family["parent_h"], dad):
        [note] = inbox(client, headers)
        assert (note["kind"], note["body"], note["from_name"], note["reward_id"]) == ("reward_request", "Ann wants Movie", "Ann", reward["id"])

    client.post(f"/api/parent/redemptions/{redemption['id']}/fulfill", headers=family["parent_h"])
    client.post(f"/api/parent/redemptions/{redemption['id']}/fulfill", headers=family["parent_h"])  # again: no second one
    assert kinds(client, family["kid_h"][0]) == [("reward_decision", "Reward ready! 🎉", "Movie is all set. Enjoy!")]


def test_coin_changes_say_good_or_bad_with_the_amount(client, family):
    client.post(f"/api/parent/children/{family['kids'][0]}/coin-changes", json={"kind": "good", "amount": 3, "reason": "Helped"}, headers=family["parent_h"])
    client.post(f"/api/parent/children/{family['kids'][0]}/coin-changes", json={"kind": "bad", "amount": 2, "reason": "Late"}, headers=family["parent_h"])

    assert kinds(client, family["kid_h"][0]) == [
        ("coin_change", "Bad: −2 gold coins 🪙", "Late"),
        ("coin_change", "Good: +3 gold coins 🪙", "Helped"),
    ]


# ---------------------------------------------------------------- acting on the inbox


def first_note(client, headers):
    return inbox(client, headers)[0]


def test_archive_restore_and_dismiss(client, family):
    create(client, family)
    headers = family["kid_h"][0]
    note_id = first_note(client, headers)["id"]

    archived = client.post(f"/api/me/notifications/{note_id}/archive", headers=headers)
    assert archived.status_code == 200 and archived.json()["archived"] is True
    assert inbox(client, headers) == []
    assert [n["id"] for n in inbox(client, headers, archived=True)] == [note_id]

    restored = client.post(f"/api/me/notifications/{note_id}/restore", headers=headers)
    assert restored.status_code == 200 and restored.json()["archived"] is False
    assert [n["id"] for n in inbox(client, headers)] == [note_id]
    assert inbox(client, headers, archived=True) == []

    assert client.post(f"/api/me/notifications/{note_id}/dismiss", headers=headers).json() == {"message": "Notification dismissed"}
    assert inbox(client, headers) == [] and inbox(client, headers, archived=True) == []
    for action in ("dismiss", "archive", "restore", "reply"):
        response = client.post(f"/api/me/notifications/{note_id}/{action}", json={"message": "hi"}, headers=headers)
        assert response.status_code == 404


def test_only_the_recipient_can_act_on_a_notification(client, family):
    create(client, family)
    note_id = first_note(client, family["kid_h"][0])["id"]
    ben = family["kid_h"][1]
    for action in ("dismiss", "archive", "restore", "reply"):
        assert client.post(f"/api/me/notifications/{note_id}/{action}", json={"message": "hi"}, headers=ben).status_code == 404
    assert client.post("/api/me/notifications/9999/archive", headers=family["kid_h"][0]).status_code == 404
    assert client.post("/api/me/notifications/9999/reply", json={"message": "hi"}, headers=family["kid_h"][0]).status_code == 404
    assert inbox(client, ben) == []


def test_the_inbox_is_newest_first(client, family):
    create(client, family, title="First")
    create(client, family, title="Second")
    assert [n["body"] for n in inbox(client, family["kid_h"][0])] == ["Mom gave you: Second", "Mom gave you: First"]


def test_a_parent_replies_and_the_kid_can_answer_back(client, db, family):
    dad = add_dad(client, db, family)
    task = approval_task(client, family)
    client.post(f"/api/child/tasks/{task['id']}/complete", headers=family["kid_h"][0])
    note = first_note(client, family["parent_h"])
    assert note["can_reply"] is True

    response = client.post(f"/api/me/notifications/{note['id']}/reply", json={"message": "Great job, Ann!"}, headers=family["parent_h"])
    assert response.json() == {"message": "Reply sent"}
    [reply] = [n for n in inbox(client, family["kid_h"][0]) if n["kind"] == "reply"]
    assert (reply["title"], reply["body"], reply["from_name"], reply["can_reply"]) == ("Reply 💬", "Great job, Ann!", "Mom", True)
    assert [n["kind"] for n in inbox(client, dad)] == ["approval_request"]

    answer = client.post(f"/api/me/notifications/{reply['id']}/reply", json={"message": "Thanks!"}, headers=family["kid_h"][0])
    assert answer.status_code == 200
    assert [(n["body"], n["from_name"]) for n in inbox(client, family["parent_h"]) if n["kind"] == "reply"] == [("Thanks!", "Ann")]


def test_system_notes_have_nobody_to_reply_to(client, family):
    make_coins_reach_target(client, family)
    [goal] = [n for n in inbox(client, family["kid_h"][0]) if n["kind"] == "allowance_earned"]
    assert (goal["from_name"], goal["can_reply"]) == (None, False)
    assert client.post(f"/api/me/notifications/{goal['id']}/reply", json={"message": "thanks"}, headers=family["kid_h"][0]).status_code == 400


def test_replies_need_a_message_of_one_to_500_characters(client, family):
    create(client, family)
    note_id = first_note(client, family["kid_h"][0])["id"]
    assert client.post(f"/api/me/notifications/{note_id}/reply", json={"message": ""}, headers=family["kid_h"][0]).status_code == 422
    assert client.post(f"/api/me/notifications/{note_id}/reply", json={"message": "x" * 501}, headers=family["kid_h"][0]).status_code == 422
    assert client.post(f"/api/me/notifications/{note_id}/reply", json={"message": "x" * 500}, headers=family["kid_h"][0]).status_code == 200


def test_a_note_from_a_parent_who_was_removed_cannot_be_replied_to(client, db, family):
    make_user(db, "dad", models.UserRole.parent, full_name="Dad", family_id=family["family_id"])
    dad = login(client, "dad")
    client.post(f"/api/parent/children/{family['kids'][0]}/coin-changes", json={"kind": "good", "amount": 1, "reason": "Tidy"}, headers=dad)
    dad_id = client.get("/api/me", headers=dad).json()["id"]
    assert client.delete(f"/api/parent/members/{dad_id}", headers=family["parent_h"]).status_code == 200

    [note] = [n for n in inbox(client, family["kid_h"][0]) if n["kind"] == "coin_change"]
    assert (note["from_name"], note["can_reply"]) == (None, False)
    assert client.post(f"/api/me/notifications/{note['id']}/reply", json={"message": "hi"}, headers=family["kid_h"][0]).status_code == 400


def test_removing_a_kid_takes_their_inbox_with_them(client, db, family):
    create(client, family)
    kid_id = family["kids"][0]
    assert client.delete(f"/api/parent/members/{kid_id}", headers=family["parent_h"]).status_code == 200
    assert db.query(models.Notification).filter(models.Notification.recipient_id == kid_id).count() == 0


# ---------------------------------------------------------------- replies quote what they answer


def test_a_reply_quotes_the_note_it_answers(client, family):
    task = approval_task(client, family)
    client.post(f"/api/child/tasks/{task['id']}/complete", headers=family["kid_h"][0])
    note = first_note(client, family["parent_h"])
    assert note["quote"] is None  # only replies quote

    client.post(f"/api/me/notifications/{note['id']}/reply", json={"message": "Great job, Ann!"}, headers=family["parent_h"])

    [reply] = [n for n in inbox(client, family["kid_h"][0]) if n["kind"] == "reply"]
    assert (reply["body"], reply["quote"]) == ("Great job, Ann!", "Approval needed 👀: Ann finished Chore")


def test_a_reply_quotes_only_the_body_when_the_note_has_no_title(client, db, family):
    db.add(models.Notification(recipient_id=family["kids"][0], sender_id=family["parent"], kind="announcement", title="", body="Pizza on Friday"))
    db.commit()
    note = first_note(client, family["kid_h"][0])

    client.post(f"/api/me/notifications/{note['id']}/reply", json={"message": "Yum"}, headers=family["kid_h"][0])

    [reply] = [n for n in inbox(client, family["parent_h"]) if n["kind"] == "reply"]
    assert reply["quote"] == "Pizza on Friday"


# ---------------------------------------------------------------- where a notification points


def test_notifications_point_at_the_mission_reward_or_screen_they_are_about(client, family):
    task = approval_task(client, family)
    client.post(f"/api/child/tasks/{task['id']}/complete", headers=family["kid_h"][0])
    client.post(f"/api/parent/tasks/{task['id']}/approve", json={"child_id": family["kids"][0]}, headers=family["parent_h"])
    reward = client.post("/api/parent/rewards", json={"name": "Pizza night", "cost": 1}, headers=family["parent_h"]).json()
    client.post("/api/child/suggestions", json={"title": "Wash the car"}, headers=family["kid_h"][1])
    client.post("/api/child/reward-suggestions", json={"name": "Bike ride", "cost": 3}, headers=family["kid_h"][1])
    make_coins_reach_target(client, family)
    client.post(f"/api/child/rewards/{reward['id']}/redeem", headers=family["kid_h"][0])

    parent_targets = {n["kind"]: n["target"] for n in inbox(client, family["parent_h"])}
    assert parent_targets["approval_request"] == f"task:{task['id']}"
    assert parent_targets["mission_idea"] == "suggestions"
    assert parent_targets["reward_idea"] == "ideas"
    assert parent_targets["reward_request"] == f"reward:{reward['id']}"
    kid_targets = {n["kind"]: n["target"] for n in inbox(client, family["kid_h"][0])}
    assert kid_targets["mission_assigned"] == f"task:{task['id']}"
    assert kid_targets["approved"] == f"task:{task['id']}"
    assert kid_targets["allowance_earned"] == "allowance"
    assert kid_targets["coin_change"] == "coins"


@pytest.mark.parametrize(
    "kind, expected",
    [
        ("approval_request", "approvals"),
        ("mission_idea", "suggestions"),
        ("reward_idea", "ideas"),
        ("reward_request", "requests"),
        ("coin_change", "coins"),
        ("allowance_earned", "allowance"),
        ("reply", None),
        ("announcement", None),
        ("reward_decision", None),
    ],
)
def test_a_notification_without_a_mission_or_reward_points_at_its_kind(client, db, family, kind, expected):
    db.add(models.Notification(recipient_id=family["kids"][0], kind=kind, title="Hi", body="There"))
    db.commit()
    [note] = inbox(client, family["kid_h"][0])
    assert note["target"] == expected
