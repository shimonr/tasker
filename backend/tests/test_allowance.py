from datetime import date, timedelta

from app import crud, models, push
from app.timeutil import utcnow
from conftest import login, make_user


def set_target(client, family, target=5, period="week"):
    response = client.put(f"/api/parent/children/{family['kids'][0]}/allowance", json={"target": target, "period": period}, headers=family["parent_h"])
    assert response.status_code == 200, response.text
    return response.json()


def add_change(client, family, kind="good", amount=3, reason="Helped", child=0):
    return client.post(
        f"/api/parent/children/{family['kids'][child]}/coin-changes",
        json={"kind": kind, "amount": amount, "reason": reason},
        headers=family["parent_h"],
    )


def complete_mission(client, family, stars):
    task = client.post("/api/parent/tasks", json={"title": f"{stars} stars", "stars": stars, "assignee_ids": [family["kids"][0]]}, headers=family["parent_h"]).json()
    client.post(f"/api/child/tasks/{task['id']}/complete", headers=family["kid_h"][0])


def test_weeks_run_monday_to_sunday_and_months_are_calendar_months():
    assert crud.period_bounds("week", date(2026, 11, 18)) == (date(2026, 11, 16), date(2026, 11, 22))
    assert crud.period_bounds("week", date(2026, 11, 16)) == (date(2026, 11, 16), date(2026, 11, 22))
    assert crud.period_bounds("week", date(2026, 11, 22)) == (date(2026, 11, 16), date(2026, 11, 22))
    assert crud.period_bounds("month", date(2026, 11, 18)) == (date(2026, 11, 1), date(2026, 11, 30))
    assert crud.period_bounds("month", date(2028, 2, 10)) == (date(2028, 2, 1), date(2028, 2, 29))


def test_each_star_is_a_gold_coin_and_last_periods_stars_do_not_count(client, family, db):
    complete_mission(client, family, 4)
    db.add(models.CompletionEvent(child_id=family["kids"][0], task_title="Last month", stars=9, completed_at=utcnow() - timedelta(days=40)))
    db.commit()

    view = client.get("/api/child/allowance", headers=family["kid_h"][0]).json()

    assert view["coins"] == 4
    assert view["target"] is None and view["earned"] is False
    assert view["period_start"] <= view["period_end"]


def test_the_parent_sets_the_target_and_period_and_the_kid_sees_progress(client, family):
    set_target(client, family, target=5, period="month")

    view = client.get("/api/child/allowance", headers=family["kid_h"][0]).json()

    assert (view["target"], view["period"]) == (5, "month")
    assert view["period_start"] == utcnow().date().replace(day=1).isoformat()


def test_good_and_bad_changes_move_the_coins_and_earning_the_allowance(client, family):
    set_target(client, family, target=5)
    kid_h = family["kid_h"][0]

    assert add_change(client, family, "good", 3, "Helped with dinner").status_code == 200
    assert add_change(client, family, "bad", 4, "Left the light on").status_code == 200
    view = client.get("/api/child/allowance", headers=kid_h).json()
    assert view["coins"] == -1 and view["earned"] is False

    add_change(client, family, "good", 6, "Bonus for the tidy room")
    view = client.get("/api/child/allowance", headers=kid_h).json()
    assert view["coins"] == 5 and view["earned"] is True
    assert [(c["kind"], c["amount"], c["reason"], c["parent_name"]) for c in view["changes"]] == [
        ("good", 6, "Bonus for the tidy room", "Mom"),
        ("bad", 4, "Left the light on", "Mom"),
        ("good", 3, "Helped with dinner", "Mom"),
    ]


def test_earning_uses_the_target_only_when_one_is_set(client, family):
    add_change(client, family, "good", 2)
    assert client.get("/api/child/allowance", headers=family["kid_h"][0]).json()["earned"] is False

    set_target(client, family, target=2)
    assert client.get("/api/child/allowance", headers=family["kid_h"][0]).json()["earned"] is True

    client.put(f"/api/parent/children/{family['kids'][0]}/allowance", json={"target": None, "period": "week"}, headers=family["parent_h"])
    view = client.get("/api/child/allowance", headers=family["kid_h"][0]).json()
    assert view["target"] is None and view["earned"] is False


def test_old_changes_and_stars_are_not_part_of_this_period(client, family, db):
    db.add(models.CoinChange(child_id=family["kids"][0], parent_id=family["parent"], kind="bad", amount=5, reason="Old", created_at=utcnow() - timedelta(days=40)))
    db.commit()

    view = client.get("/api/child/allowance", headers=family["kid_h"][0]).json()

    assert view["coins"] == 0 and view["changes"] == []


def test_a_coin_change_notifies_the_kid_with_its_sign_and_reason(client, family, monkeypatch):
    calls = []
    monkeypatch.setattr(push, "notify", lambda *args: calls.append(args))

    add_change(client, family, "good", 3, "Helped")
    add_change(client, family, "bad", 2, "Late")

    assert calls == [
        (family["kids"][0], "Gold coins updated 🪙", "+3 coins: Helped", "/child"),
        (family["kids"][0], "Gold coins updated 🪙", "−2 coins: Late", "/child"),
    ]


def test_a_parent_can_undo_a_coin_change_in_their_family_only(client, family, db):
    change = add_change(client, family, "bad", 4, "Oops").json()
    make_user(db, "other", models.UserRole.parent)
    other_h = login(client, "other")

    assert client.delete(f"/api/parent/coin-changes/{change['id']}", headers=other_h).status_code == 404
    assert client.delete("/api/parent/coin-changes/9999", headers=family["parent_h"]).status_code == 404
    assert client.delete(f"/api/parent/coin-changes/{change['id']}", headers=family["parent_h"]).json() == {"message": "Coin change removed."}
    assert client.get("/api/child/allowance", headers=family["kid_h"][0]).json()["coins"] == 0


def test_a_removed_parents_changes_stay_without_their_name(client, family, db):
    dad = make_user(db, "dad", models.UserRole.parent, family_id=family["family_id"])
    client.post(f"/api/parent/children/{family['kids'][0]}/coin-changes", json={"kind": "good", "amount": 2, "reason": "From dad"}, headers=login(client, "dad"))

    client.delete(f"/api/parent/members/{dad.id}", headers=family["parent_h"])

    view = client.get("/api/child/allowance", headers=family["kid_h"][0]).json()
    assert view["changes"][0]["reason"] == "From dad" and view["changes"][0]["parent_name"] is None
    assert view["coins"] == 2


def test_only_parents_of_the_kids_family_manage_allowances(client, family, db):
    make_user(db, "other", models.UserRole.parent)
    other_h = login(client, "other")
    kid_id = family["kids"][0]

    assert client.get(f"/api/parent/children/{kid_id}/allowance", headers=other_h).status_code == 404
    assert client.put(f"/api/parent/children/{kid_id}/allowance", json={"target": 3, "period": "week"}, headers=other_h).status_code == 404
    assert client.post(f"/api/parent/children/{kid_id}/coin-changes", json={"kind": "good", "amount": 1, "reason": "x"}, headers=other_h).status_code == 404
    assert client.get(f"/api/parent/children/{family['parent']}/allowance", headers=family["parent_h"]).status_code == 404
    assert client.get(f"/api/parent/children/{kid_id}/allowance", headers=family["parent_h"]).status_code == 200


def test_kids_cannot_change_allowances_and_parents_cannot_read_their_own_kid_view_as_kids(client, family):
    kid_h = family["kid_h"][0]
    kid_id = family["kids"][0]

    assert client.put(f"/api/parent/children/{kid_id}/allowance", json={"target": 3, "period": "week"}, headers=kid_h).status_code == 403
    assert client.post(f"/api/parent/children/{kid_id}/coin-changes", json={"kind": "good", "amount": 1, "reason": "x"}, headers=kid_h).status_code == 403
    assert client.get("/api/child/allowance", headers=family["parent_h"]).status_code == 403


def test_allowance_inputs_are_validated(client, family):
    kid = family["kids"][0]
    assert client.put(f"/api/parent/children/{kid}/allowance", json={"target": 1001, "period": "week"}, headers=family["parent_h"]).status_code == 422
    assert client.put(f"/api/parent/children/{kid}/allowance", json={"target": 3, "period": "year"}, headers=family["parent_h"]).status_code == 422
    assert add_change(client, family, "meh", 3).status_code == 422
    assert add_change(client, family, "good", 0).status_code == 422
    assert add_change(client, family, "good", 101).status_code == 422
    assert add_change(client, family, "good", 3, reason="   ").status_code == 422


# ---------------------------------------------------------------- reaching the goal


def goal_notes(client, headers):
    return [n for n in client.get("/api/me/notifications", headers=headers).json() if n["kind"] == "allowance_earned"]


def add_dad(client, db, family):
    make_user(db, "dad", models.UserRole.parent, full_name="Dad", family_id=family["family_id"])
    return login(client, "dad")


def test_reaching_the_goal_tells_the_kid_and_every_parent_once(client, db, family):
    dad = add_dad(client, db, family)
    set_target(client, family, target=5)
    complete_mission(client, family, 4)
    assert goal_notes(client, family["kid_h"][0]) == []

    complete_mission(client, family, 2)
    for headers in (family["kid_h"][0], family["parent_h"], dad):
        [note] = goal_notes(client, headers)
        assert (note["title"], note["body"], note["from_name"]) == ("Allowance goal reached! 🏆", "Ann reached their goal of 5 coins this week.", None)

    # Further coins this week do not repeat it, and neither does dipping under the goal and climbing back.
    complete_mission(client, family, 1)
    add_change(client, family, "bad", 10, "Oops")
    assert len(goal_notes(client, family["kid_h"][0])) == 1
    add_change(client, family, "good", 10, "Sorry")
    assert len(goal_notes(client, family["kid_h"][0])) == 1
    assert len(goal_notes(client, family["parent_h"])) == 1


def test_a_new_period_can_tell_them_again(client, db, family):
    set_target(client, family, target=3)
    complete_mission(client, family, 4)
    assert len(goal_notes(client, family["kid_h"][0])) == 1

    db.query(models.Notification).filter(models.Notification.kind == "allowance_earned").update({"created_at": utcnow() - timedelta(days=40)})
    db.commit()
    add_change(client, family, "good", 1, "Extra")

    assert len(goal_notes(client, family["kid_h"][0])) == 2


def test_a_target_set_below_the_coins_tells_them_right_away_and_only_once(client, family):
    complete_mission(client, family, 4)
    set_target(client, family, target=5)
    assert goal_notes(client, family["kid_h"][0]) == []

    set_target(client, family, target=3)
    assert len(goal_notes(client, family["kid_h"][0])) == 1
    set_target(client, family, target=2)
    assert len(goal_notes(client, family["kid_h"][0])) == 1


def test_a_penalty_and_its_removal_do_not_tell_them_twice(client, family):
    set_target(client, family, target=3)
    complete_mission(client, family, 4)
    penalty = add_change(client, family, "bad", 1, "Late").json()
    assert client.get("/api/child/allowance", headers=family["kid_h"][0]).json()["earned"] is True

    client.delete(f"/api/parent/coin-changes/{penalty['id']}", headers=family["parent_h"])

    assert len(goal_notes(client, family["kid_h"][0])) == 1


def test_parents_get_the_goal_email_only_when_their_setting_is_on(client, db, family, sent_emails):
    dad = add_dad(client, db, family)
    client.put("/api/me/notification-settings", json={"email": {"mission_done": True, "approval_requests": True, "reward_requests": True, "announcements": True, "allowance": False}}, headers=dad)
    set_target(client, family, target=4)
    sent_emails.clear()

    complete_mission(client, family, 4)

    assert [args for name, args in sent_emails if name == "send_allowance_earned"] == [("parent@example.com", "Mom", "Ann", 4, "week")]
    assert len(goal_notes(client, dad)) == 1
