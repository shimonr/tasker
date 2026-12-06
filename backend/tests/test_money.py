import pytest

from app import models
from conftest import login, make_user
from test_notifications import add_dad, inbox


def money_url(family, child=0):
    return f"/api/parent/children/{family['kids'][child]}/money"


def parent_adds(client, family, amount, reason="Pocket money", child=0, headers=None):
    return client.post(f"{money_url(family, child)}/transactions", json={"amount": amount, "reason": reason}, headers=headers or family["parent_h"])


def kid_asks(client, family, direction="claim", amount=100, reason="Washed the car", child=0):
    return client.post("/api/child/money/transactions", json={"direction": direction, "amount": amount, "reason": reason}, headers=family["kid_h"][child])


def decide(client, headers, transaction_id, approve=True):
    return client.post(f"/api/parent/money/transactions/{transaction_id}/decide", json={"approve": approve}, headers=headers)


def parent_view(client, family, child=0):
    response = client.get(money_url(family, child), headers=family["parent_h"])
    assert response.status_code == 200, response.text
    return response.json()


def kid_view(client, family, child=0):
    response = client.get("/api/child/money", headers=family["kid_h"][child])
    assert response.status_code == 200, response.text
    return response.json()


def money_notes(client, headers, kind):
    return [n for n in inbox(client, headers) if n["kind"] == kind]


# ---------------------------------------------------------------- the log and the balance


def test_a_new_kid_has_an_empty_log_and_a_zero_balance(client, family):
    assert parent_view(client, family) == {"child_id": family["kids"][0], "currency": "HUF", "balance": 0, "transactions": []}
    assert kid_view(client, family) == parent_view(client, family)


def test_a_parent_adds_money_at_once_and_the_kid_is_told(client, family):
    response = parent_adds(client, family, 1500.5, "Pocket money")

    assert response.status_code == 200, response.text
    line = response.json()
    assert set(line) == {"id", "amount", "reason", "status", "created_by_name", "created_by_role", "source", "created_at", "decided_by_name", "decided_at"}
    assert (line["amount"], line["reason"], line["status"], line["created_by_name"], line["created_by_role"]) == (1500.5, "Pocket money", "confirmed", "Mom", "parent")
    assert (line["decided_by_name"], line["decided_at"]) == (None, None)
    assert parent_view(client, family)["balance"] == 1500.5 == kid_view(client, family)["balance"]
    [note] = money_notes(client, family["kid_h"][0], "money_decision")
    assert (note["title"], note["body"], note["from_name"], note["target"], note["actions"]) == ("Money added 💰", "Mom added 1500.50 HUF: Pocket money", "Mom", "money", [])


def test_a_parent_takes_money_away_with_a_negative_amount(client, family):
    parent_adds(client, family, 1000)

    line = parent_adds(client, family, -250.25, "Broke a plate").json()

    assert (line["amount"], line["status"]) == (-250.25, "confirmed")
    assert kid_view(client, family)["balance"] == 749.75
    [taken, _added] = money_notes(client, family["kid_h"][0], "money_decision")
    assert (taken["title"], taken["body"]) == ("Money taken 💸", "Mom took 250.25 HUF: Broke a plate")


def test_notifications_and_the_log_use_the_kids_currency_and_whole_sums_have_no_decimals(client, family):
    client.put(f"/api/parent/children/{family['kids'][0]}/currency", json={"currency": "USD"}, headers=family["parent_h"])

    parent_adds(client, family, 20, "Birthday")

    assert kid_view(client, family)["currency"] == parent_view(client, family)["currency"] == "USD"
    assert money_notes(client, family["kid_h"][0], "money_decision")[0]["body"] == "Mom added 20 USD: Birthday"


def test_the_balance_is_exact_even_where_floats_are_not(client, family):
    for _ in range(10):
        parent_adds(client, family, 0.1)
    parent_adds(client, family, 0.2, child=1)
    parent_adds(client, family, 0.1, child=1)

    assert parent_view(client, family)["balance"] == 1.0
    assert parent_view(client, family, 1)["balance"] == 0.3
    assert {t["amount"] for t in parent_view(client, family)["transactions"]} == {0.1}


def test_the_log_lists_everything_newest_first_but_only_confirmed_lines_count(client, family):
    parent_adds(client, family, 500, "First")
    declined = kid_asks(client, family, "claim", 70, "Declined one").json()
    pending = kid_asks(client, family, "debt", 30, "Still waiting").json()
    decide(client, family["parent_h"], declined["id"], approve=False)
    parent_adds(client, family, -100, "Last")

    view = parent_view(client, family)

    assert [(t["reason"], t["status"]) for t in view["transactions"]] == [("Last", "confirmed"), ("Still waiting", "pending"), ("Declined one", "declined"), ("First", "confirmed")]
    assert view["balance"] == 400
    assert pending["id"] in [t["id"] for t in kid_view(client, family)["transactions"]]


@pytest.mark.parametrize(
    "body",
    [
        {"amount": 0, "reason": "Nothing"},
        {"amount": 1.005, "reason": "Too precise"},
        {"amount": 1_000_000_000.01, "reason": "Too big"},
        {"amount": -1_000_000_000.01, "reason": "Too big"},
        {"amount": "lots", "reason": "Not a number"},
        {"amount": 5, "reason": ""},
        {"amount": 5, "reason": "   "},
        {"amount": 5, "reason": "x" * 201},
        {"amount": 5},
        {"reason": "No amount"},
    ],
)
def test_a_parent_transaction_must_be_a_real_non_zero_amount_with_a_reason(client, family, body):
    response = client.post(f"{money_url(family)}/transactions", json=body, headers=family["parent_h"])

    assert response.status_code == 422
    assert parent_view(client, family)["transactions"] == []


def test_the_reason_is_trimmed_and_may_be_200_characters(client, family):
    assert parent_adds(client, family, 5, "  Chores  ").json()["reason"] == "Chores"
    assert parent_adds(client, family, 5, "y" * 200).status_code == 200


# ---------------------------------------------------------------- a kid asks


def test_a_kids_claim_waits_for_the_parents_and_every_parent_is_asked(client, db, family):
    dad_h = add_dad(client, db, family)

    response = kid_asks(client, family, "claim", 120.5, "Washed the car")

    assert response.status_code == 200, response.text
    line = response.json()
    assert (line["amount"], line["status"], line["created_by_name"], line["created_by_role"], line["decided_by_name"]) == (120.5, "pending", "Ann", "child", None)
    assert kid_view(client, family)["balance"] == 0  # not counted until a parent confirms
    for headers in (family["parent_h"], dad_h):
        [note] = money_notes(client, headers, "money_request")
        assert (note["title"], note["from_name"], note["target"], note["actions"], note["can_reply"]) == ("Money request 💰", "Ann", "money", ["approve", "decline"], True)
        assert note["body"] == "Ann says you owe them 120.50 HUF: Washed the car"
    assert parent_view(client, family)["transactions"][0]["id"] == line["id"]
    assert money_notes(client, family["kid_h"][1], "money_request") == []


def test_a_kids_debt_is_stored_as_a_negative_amount(client, family):
    line = kid_asks(client, family, "debt", 40, "Borrowed for a toy").json()

    assert line["amount"] == -40
    [note] = money_notes(client, family["parent_h"], "money_request")
    assert note["body"] == "Ann says they owe you 40 HUF: Borrowed for a toy"
    decide(client, family["parent_h"], line["id"])
    assert kid_view(client, family)["balance"] == -40


@pytest.mark.parametrize(
    "body",
    [
        {"direction": "claim", "amount": 0, "reason": "Zero"},
        {"direction": "claim", "amount": -5, "reason": "Negative"},
        {"direction": "debt", "amount": 1.001, "reason": "Too precise"},
        {"direction": "debt", "amount": 1_000_000_000.01, "reason": "Too big"},
        {"direction": "gift", "amount": 5, "reason": "Unknown direction"},
        {"amount": 5, "reason": "No direction"},
        {"direction": "claim", "amount": 5, "reason": ""},
        {"direction": "claim", "amount": 5, "reason": "x" * 201},
    ],
)
def test_a_kids_request_must_be_valid(client, family, body):
    assert client.post("/api/child/money/transactions", json=body, headers=family["kid_h"][0]).status_code == 422
    assert kid_view(client, family)["transactions"] == []
    assert money_notes(client, family["parent_h"], "money_request") == []


# ---------------------------------------------------------------- the parents decide


def test_approving_a_request_confirms_it_and_tells_the_kid(client, family):
    line = kid_asks(client, family, "claim", 100, "Washed the car").json()

    response = decide(client, family["parent_h"], line["id"], approve=True)

    assert response.status_code == 200, response.text
    done = response.json()
    assert (done["id"], done["amount"], done["status"], done["decided_by_name"], done["created_by_role"]) == (line["id"], 100, "confirmed", "Mom", "child")
    assert done["decided_at"] is not None
    assert kid_view(client, family)["balance"] == 100
    [note] = money_notes(client, family["kid_h"][0], "money_decision")
    assert (note["title"], note["body"], note["from_name"], note["target"]) == ("Money request approved ✅", "Mom approved your request: 100 HUF for Washed the car", "Mom", "money")
    assert money_notes(client, family["parent_h"], "money_request")[0]["actions"] == []


def test_declining_a_request_keeps_it_in_the_log_and_tells_the_kid(client, family):
    line = kid_asks(client, family, "claim", 100, "Washed the car").json()

    done = decide(client, family["parent_h"], line["id"], approve=False).json()

    assert (done["status"], done["decided_by_name"]) == ("declined", "Mom")
    view = kid_view(client, family)
    assert (view["balance"], [(t["id"], t["status"]) for t in view["transactions"]]) == (0, [(line["id"], "declined")])
    [note] = money_notes(client, family["kid_h"][0], "money_decision")
    assert (note["title"], note["body"]) == ("Money request declined", "Mom declined your request: 100 HUF for Washed the car")


def test_a_request_is_decided_only_once(client, db, family):
    dad_h = add_dad(client, db, family)
    line = kid_asks(client, family).json()
    assert decide(client, family["parent_h"], line["id"]).status_code == 200

    for headers, approve in ((family["parent_h"], False), (dad_h, True)):
        again = decide(client, headers, line["id"], approve)
        assert (again.status_code, again.json()["detail"]) == (409, "Already handled.")
    assert kid_view(client, family)["transactions"][0]["status"] == "confirmed"
    assert len(money_notes(client, family["kid_h"][0], "money_decision")) == 1


def test_only_a_pending_request_of_the_parents_family_can_be_decided(client, db, family):
    line = kid_asks(client, family).json()
    confirmed = parent_adds(client, family, 5).json()
    make_user(db, "dad", models.UserRole.parent)
    stranger = login(client, "dad")

    assert decide(client, stranger, line["id"]).status_code == 404
    assert decide(client, family["parent_h"], 99999).status_code == 404
    assert decide(client, family["parent_h"], confirmed["id"]).status_code == 409  # a parent's own line is never pending
    assert decide(client, family["kid_h"][0], line["id"]).status_code == 403
    assert client.post(f"/api/parent/money/transactions/{line['id']}/decide", json={"approve": True}).status_code == 401
    assert client.post(f"/api/parent/money/transactions/{line['id']}/decide", json={}, headers=family["parent_h"]).status_code == 422
    assert kid_view(client, family)["transactions"][-1]["status"] == "pending"


# ---------------------------------------------------------------- who can see and add what


def test_money_is_private_to_the_kids_family(client, db, family):
    parent_adds(client, family, 50)
    make_user(db, "dad", models.UserRole.parent)
    stranger = login(client, "dad")

    assert client.get(money_url(family), headers=stranger).status_code == 404
    assert parent_adds(client, family, 5, headers=stranger).status_code == 404
    assert client.get(f"/api/parent/children/{family['parent']}/money", headers=family["parent_h"]).status_code == 404
    assert client.get(money_url(family), headers=family["kid_h"][0]).status_code == 403
    assert parent_adds(client, family, 5, headers=family["kid_h"][0]).status_code == 403
    assert client.get("/api/child/money", headers=family["parent_h"]).status_code == 403
    assert client.post("/api/child/money/transactions", json={"direction": "claim", "amount": 5, "reason": "x"}, headers=family["parent_h"]).status_code == 403
    assert client.get(money_url(family)).status_code == 401
    assert client.get("/api/child/money").status_code == 401
    assert kid_view(client, family, 1)["transactions"] == []  # another kid in the same family sees only their own log
    assert len(kid_view(client, family, 0)["transactions"]) == 1


def test_the_log_is_permanent_there_is_no_way_to_change_or_delete_a_line(client, family):
    line = parent_adds(client, family, 50, "Keep me").json()
    before = parent_view(client, family)
    paths = [
        f"/api/parent/money/transactions/{line['id']}",
        f"{money_url(family)}/transactions/{line['id']}",
        f"{money_url(family)}/transactions",
        f"/api/child/money/transactions/{line['id']}",
        "/api/child/money/transactions",
        f"/api/parent/money/transactions/{line['id']}/decide",
    ]

    for path in paths:
        for method in ("delete", "put", "patch"):
            for headers in (family["parent_h"], family["kid_h"][0]):
                response = getattr(client, method)(path, headers=headers, **({} if method == "delete" else {"json": {"amount": 1, "reason": "changed"}}))
                assert response.status_code in (404, 405), (method, path, response.status_code)

    assert parent_view(client, family) == before
    assert before["transactions"][0]["id"] == line["id"] and before["balance"] == 50


def test_removing_a_kid_removes_their_log_and_removing_a_parent_keeps_the_log_without_the_name(client, db, family):
    dad_h = add_dad(client, db, family)
    dad = db.query(models.User).filter(models.User.username == "dad").one()
    parent_adds(client, family, 50, "From Dad", headers=dad_h)
    line = kid_asks(client, family).json()
    decide(client, dad_h, line["id"])
    parent_adds(client, family, 5, child=1)

    assert client.delete(f"/api/parent/members/{dad.id}", headers=family["parent_h"]).status_code == 200
    names = {t["reason"]: (t["created_by_name"], t["created_by_role"], t["decided_by_name"]) for t in kid_view(client, family)["transactions"]}
    assert names == {"From Dad": (None, "parent", None), "Washed the car": ("Ann", "child", None)}
    assert kid_view(client, family)["balance"] == 150

    assert client.delete(f"/api/parent/members/{family['kids'][0]}", headers=family["parent_h"]).status_code == 200
    assert db.query(models.MoneyTransaction).count() == 1
    assert parent_view(client, family, 1)["balance"] == 5


# ---------------------------------------------------------------- from the inbox


def test_a_money_request_is_decided_from_the_notification_and_archived(client, family):
    line = kid_asks(client, family, "claim", 80, "Raked the leaves").json()
    note = money_notes(client, family["parent_h"], "money_request")[0]

    response = client.post(f"/api/me/notifications/{note['id']}/action", json={"action": "approve"}, headers=family["parent_h"])

    assert response.status_code == 200, response.text
    assert set(response.json()) == {"message"}
    [done] = kid_view(client, family)["transactions"]
    assert (done["id"], done["status"], done["decided_by_name"]) == (line["id"], "confirmed", "Mom")
    assert kid_view(client, family)["balance"] == 80
    assert [n["title"] for n in money_notes(client, family["kid_h"][0], "money_decision")] == ["Money request approved ✅"]
    [archived] = [n for n in inbox(client, family["parent_h"], archived=True) if n["kind"] == "money_request"]
    assert (archived["id"], archived["actions"]) == (note["id"], [])
    again = client.post(f"/api/me/notifications/{note['id']}/action", json={"action": "decline"}, headers=family["parent_h"])
    assert (again.status_code, again.json()["detail"]) == (409, "Already handled.")


def test_a_money_request_can_be_declined_from_the_notification(client, family):
    kid_asks(client, family, "debt", 25, "Borrowed")
    note = money_notes(client, family["parent_h"], "money_request")[0]

    assert client.post(f"/api/me/notifications/{note['id']}/action", json={"action": "decline"}, headers=family["parent_h"]).status_code == 200

    assert (kid_view(client, family)["balance"], kid_view(client, family)["transactions"][0]["status"]) == (0, "declined")
    assert money_notes(client, family["kid_h"][0], "money_decision")[0]["title"] == "Money request declined"


def test_a_request_decided_elsewhere_loses_its_actions_in_every_inbox(client, db, family):
    dad_h = add_dad(client, db, family)
    line = kid_asks(client, family).json()
    decide(client, family["parent_h"], line["id"], approve=False)

    for headers in (family["parent_h"], dad_h):
        [note] = money_notes(client, headers, "money_request")
        assert note["actions"] == []
    dad_note = money_notes(client, dad_h, "money_request")[0]
    assert client.post(f"/api/me/notifications/{dad_note['id']}/action", json={"action": "approve"}, headers=dad_h).status_code == 409


def test_a_fulfill_action_does_not_fit_a_money_request(client, family):
    kid_asks(client, family)
    note = money_notes(client, family["parent_h"], "money_request")[0]

    assert client.post(f"/api/me/notifications/{note['id']}/action", json={"action": "fulfill"}, headers=family["parent_h"]).status_code == 400
    assert money_notes(client, family["parent_h"], "money_request")[0]["actions"] == ["approve", "decline"]
