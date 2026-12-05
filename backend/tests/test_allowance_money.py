import re

import pytest

from conftest import login, make_user
from app import models


def allowance_url(family, child=0):
    return f"/api/parent/children/{family['kids'][child]}/allowance"


def put_allowance(client, family, child=0, **fields):
    return client.put(allowance_url(family, child), json={"target": 5, "period": "week", **fields}, headers=family["parent_h"])


def test_a_new_kid_has_no_amount_and_the_default_currency(client, family):
    view = client.get("/api/child/allowance", headers=family["kid_h"][0]).json()

    assert (view["amount"], view["currency"]) == (None, "HUF")
    assert client.get(allowance_url(family), headers=family["parent_h"]).json()["currency"] == "HUF"


def test_the_parent_saves_the_amount_and_currency_with_the_target(client, family):
    response = put_allowance(client, family, amount=12.5, currency="USD")

    assert response.status_code == 200, response.text
    assert (response.json()["target"], response.json()["amount"], response.json()["currency"]) == (5, 12.5, "USD")
    for url, headers in ((allowance_url(family), family["parent_h"]), ("/api/child/allowance", family["kid_h"][0])):
        view = client.get(url, headers=headers).json()
        assert (view["amount"], view["currency"]) == (12.5, "USD")
    other = client.get("/api/child/allowance", headers=family["kid_h"][1]).json()
    assert (other["amount"], other["currency"]) == (None, "HUF")


def test_amounts_keep_two_exact_decimals(client, family):
    for text, expected in (("0.1", 0.1), ("0.07", 0.07), ("19.99", 19.99), ("10000000", 10000000), ("0", 0)):
        response = client.put(allowance_url(family), content=f'{{"target": 5, "period": "week", "amount": {text}}}', headers={**family["parent_h"], "Content-Type": "application/json"})
        assert response.status_code == 200, response.text
        assert response.json()["amount"] == expected
        assert re.search(r'"amount":\d+(\.\d{1,2})?[,}]', response.text), response.text


def test_leaving_the_amount_out_keeps_it_and_null_clears_it(client, family):
    put_allowance(client, family, amount=40, currency="EUR")

    kept = client.put(allowance_url(family), json={"target": 6, "period": "month"}, headers=family["parent_h"]).json()
    assert (kept["target"], kept["amount"], kept["currency"]) == (6, 40, "EUR")

    cleared = put_allowance(client, family, amount=None).json()
    assert (cleared["amount"], cleared["currency"]) == (None, "EUR")
    assert client.get("/api/child/allowance", headers=family["kid_h"][0]).json()["amount"] is None


@pytest.mark.parametrize("amount", [-1, 10_000_000.01, 1.234, "abc"])
def test_an_invalid_amount_is_a_422(client, family, amount):
    assert put_allowance(client, family, amount=amount).status_code == 422
    assert client.get(allowance_url(family), headers=family["parent_h"]).json()["amount"] is None


@pytest.mark.parametrize("currency", ["GBP", "huf", "", None])
def test_an_unknown_currency_is_a_422_and_null_keeps_the_current_one(client, family, currency):
    response = put_allowance(client, family, currency=currency)

    if currency is None:
        assert response.status_code == 200 and response.json()["currency"] == "HUF"
    else:
        assert response.status_code == 422


@pytest.mark.parametrize("currency", ["HUF", "USD", "ILS", "EUR"])
def test_every_supported_currency_can_be_chosen(client, family, currency):
    assert put_allowance(client, family, currency=currency).json()["currency"] == currency


def test_the_currency_has_its_own_endpoint(client, family):
    response = client.put(f"/api/parent/children/{family['kids'][1]}/currency", json={"currency": "ILS"}, headers=family["parent_h"])

    assert (response.status_code, response.json()) == (200, {"currency": "ILS"})
    assert client.get("/api/child/allowance", headers=family["kid_h"][1]).json()["currency"] == "ILS"
    assert client.get("/api/child/allowance", headers=family["kid_h"][0]).json()["currency"] == "HUF"
    assert client.put(f"/api/parent/children/{family['kids'][1]}/currency", json={"currency": "XXX"}, headers=family["parent_h"]).status_code == 422
    assert client.put(f"/api/parent/children/{family['kids'][1]}/currency", json={}, headers=family["parent_h"]).status_code == 422


def test_only_a_parent_of_the_same_family_changes_the_money_settings(client, db, family):
    make_user(db, "dad", models.UserRole.parent)
    stranger = login(client, "dad")

    assert put_allowance(client, family, amount=5).status_code == 200
    assert client.put(allowance_url(family), json={"target": 1, "period": "week", "amount": 99}, headers=stranger).status_code == 404
    assert client.put(f"/api/parent/children/{family['kids'][0]}/currency", json={"currency": "USD"}, headers=stranger).status_code == 404
    assert client.put(f"/api/parent/children/{family['parent']}/currency", json={"currency": "USD"}, headers=family["parent_h"]).status_code == 404
    assert client.put(f"/api/parent/children/{family['kids'][0]}/currency", json={"currency": "USD"}, headers=family["kid_h"][0]).status_code == 403
    assert client.put(f"/api/parent/children/{family['kids'][0]}/currency", json={"currency": "USD"}).status_code == 401
    view = client.get("/api/child/allowance", headers=family["kid_h"][0]).json()
    assert (view["amount"], view["currency"]) == (5, "HUF")
