from datetime import date, timedelta

import pytest

from app import crud, models
from conftest import login, make_user

START = date(2026, 1, 1)


def on(monkeypatch, day: date):
    monkeypatch.setattr(crud, "today", lambda: day)


def invest_url(family, child=0):
    return f"/api/parent/children/{family['kids'][child]}/investments"


def body(**fields):
    return {"name": "Savings", "principal": 1000, "start_date": "2026-01-01", "end_date": "2027-01-01", "annual_rate": 10, **fields}


def create(client, family, child=0, **fields):
    response = client.post(invest_url(family, child), json=body(**fields), headers=family["parent_h"])
    assert response.status_code == 200, response.text
    return response.json()


def listing(client, family, child=0):
    response = client.get(invest_url(family, child), headers=family["parent_h"])
    assert response.status_code == 200, response.text
    return response.json()


def kid_listing(client, family, child=0):
    response = client.get("/api/child/investments", headers=family["kid_h"][child])
    assert response.status_code == 200, response.text
    return response.json()


def figures(item):
    return (item["status"], item["earned"], item["current_value"], item["final_value"])


# ---------------------------------------------------------------- shapes


def test_a_kid_without_investments_has_an_empty_list(client, family):
    empty = {"child_id": family["kids"][0], "currency": "HUF", "items": [], "totals": {"principal": 0, "current_value": 0, "final_value": 0}}

    assert listing(client, family) == empty
    assert kid_listing(client, family) == empty


def test_a_parent_adds_an_investment_and_the_kid_sees_it(client, monkeypatch, family):
    on(monkeypatch, date(2026, 7, 2))  # 182 days in

    item = create(client, family, name="  Savings  ", principal=1000.5, annual_rate=5.25)

    assert set(item) == {"id", "name", "principal", "start_date", "end_date", "annual_rate", "created_at", "earned", "current_value", "final_value", "status"}
    assert (item["name"], item["principal"], item["start_date"], item["end_date"], item["annual_rate"]) == ("Savings", 1000.5, "2026-01-01", "2027-01-01", 5.25)
    assert figures(item) == ("running", 26.19, 1026.69, 1053.03)
    assert kid_listing(client, family)["items"] == listing(client, family)["items"] == [item]
    assert kid_listing(client, family)["currency"] == "HUF"
    assert kid_listing(client, family, 1)["items"] == []


def test_the_investments_use_the_kids_currency(client, family):
    client.put(f"/api/parent/children/{family['kids'][0]}/currency", json={"currency": "EUR"}, headers=family["parent_h"])

    assert listing(client, family)["currency"] == kid_listing(client, family)["currency"] == "EUR"


# ---------------------------------------------------------------- the interest maths


@pytest.mark.parametrize(
    "today, expected",
    [
        (date(2025, 12, 31), ("upcoming", 0, 1000, 1100)),  # before the start: nothing earned yet
        (date(2026, 1, 1), ("running", 0, 1000, 1100)),  # the start day: zero days have passed
        (date(2026, 1, 2), ("running", 0.27, 1000.27, 1100)),  # 100 * 1 / 365 = 0.2739...
        (date(2026, 3, 15), ("running", 20, 1020, 1100)),  # 73 days: 1000 * 10% * 73 / 365 exactly
        (date(2026, 12, 31), ("running", 99.73, 1099.73, 1100)),  # the day before the end
        (date(2027, 1, 1), ("matured", 100, 1100, 1100)),  # from the end date on
        (date(2030, 6, 1), ("matured", 100, 1100, 1100)),  # capped at the full term
    ],
)
def test_simple_interest_over_a_365_day_year(client, monkeypatch, family, today, expected):
    on(monkeypatch, today)
    created = create(client, family)

    assert figures(created) == expected
    assert figures(listing(client, family)["items"][0]) == expected
    assert figures(kid_listing(client, family)["items"][0]) == expected


def test_the_term_counts_days_between_dates_so_leap_years_are_just_more_days(client, monkeypatch, family):
    on(monkeypatch, date(2028, 12, 31))
    item = create(client, family, start_date="2028-01-01", end_date="2029-01-01")  # 366 days, rate on a 365-day year

    assert figures(item) == ("running", 100, 1100, 1100.27)


def test_money_rounds_half_up_to_two_decimals(client, monkeypatch, family):
    # 18.25 * 10% * 1 day / 365 is exactly half a cent.
    on(monkeypatch, date(2026, 1, 2))
    assert figures(create(client, family, principal=18.25, annual_rate=10)) == ("running", 0.01, 18.26, 20.08)

    # 18.24 * 10% / 365 = 0.004997: rounds down.
    assert figures(create(client, family, principal=18.24, annual_rate=10))[1] == 0


def test_a_rate_can_have_four_decimals_and_zero_means_no_interest(client, monkeypatch, family):
    on(monkeypatch, date(2027, 1, 1))

    assert figures(create(client, family, principal=1_000_000, annual_rate=3.1415)) == ("matured", 31415, 1_031_415, 1_031_415)
    assert figures(create(client, family, principal=500, annual_rate=0)) == ("matured", 0, 500, 500)
    assert figures(create(client, family, principal=1, annual_rate=0.0001)) == ("matured", 0, 1, 1)


def test_the_largest_investment_stays_exact(client, monkeypatch, family):
    on(monkeypatch, date(2027, 1, 1))

    item = create(client, family, principal=1_000_000_000, annual_rate=1000)

    assert figures(item) == ("matured", 10_000_000_000, 11_000_000_000, 11_000_000_000)


def test_totals_add_up_every_investment_and_the_oldest_start_comes_first(client, monkeypatch, family):
    on(monkeypatch, date(2026, 3, 15))
    later = create(client, family, name="Later", principal=200.5, start_date="2026-06-01", end_date="2026-12-01", annual_rate=12)
    first = create(client, family, name="First")
    tie = create(client, family, name="Tie", principal=0.1, annual_rate=0, start_date="2026-01-01", end_date="2026-02-01")

    view = listing(client, family)

    assert [i["name"] for i in view["items"]] == ["First", "Tie", "Later"]
    assert view["totals"] == {"principal": 1200.6, "current_value": 1220.6, "final_value": 1312.66}
    assert (first["status"], tie["status"], later["status"]) == ("running", "matured", "upcoming")


# ---------------------------------------------------------------- validation


@pytest.mark.parametrize(
    "fields",
    [
        {"end_date": "2026-01-01"},
        {"end_date": "2025-12-31"},
        {"principal": 0},
        {"principal": -5},
        {"principal": 1_000_000_000.01},
        {"principal": 10.005},
        {"annual_rate": -0.1},
        {"annual_rate": 1000.0001},
        {"annual_rate": 1.00001},
        {"name": ""},
        {"name": "   "},
        {"name": "x" * 81},
        {"start_date": "soon"},
        {"principal": "lots"},
    ],
)
def test_an_invalid_investment_is_a_422_and_nothing_is_saved(client, family, fields):
    assert client.post(invest_url(family), json=body(**fields), headers=family["parent_h"]).status_code == 422
    assert listing(client, family)["items"] == []


@pytest.mark.parametrize("missing", ["name", "principal", "start_date", "end_date", "annual_rate"])
def test_every_field_is_required(client, family, missing):
    payload = body()
    del payload[missing]

    assert client.post(invest_url(family), json=payload, headers=family["parent_h"]).status_code == 422


def test_the_boundaries_are_allowed(client, family):
    assert create(client, family, name="x" * 80, principal=0.01, annual_rate=1000, end_date="2026-01-02")["annual_rate"] == 1000


# ---------------------------------------------------------------- changing and removing


def test_a_parent_edits_an_investment_by_sending_every_field(client, monkeypatch, family):
    on(monkeypatch, date(2026, 3, 15))
    item = create(client, family)

    response = client.put(f"/api/parent/investments/{item['id']}", json=body(name="Bonds", principal=2000, annual_rate=5, end_date="2026-12-31"), headers=family["parent_h"])

    assert response.status_code == 200, response.text
    edited = response.json()
    assert (edited["id"], edited["name"], edited["principal"], edited["annual_rate"], edited["end_date"]) == (item["id"], "Bonds", 2000, 5, "2026-12-31")
    assert figures(edited) == ("running", 20, 2020, 2099.73)
    assert listing(client, family)["items"] == [edited]
    assert kid_listing(client, family)["items"] == [edited]


def test_an_invalid_edit_changes_nothing(client, family):
    item = create(client, family)

    for fields in ({"end_date": "2026-01-01"}, {"principal": 0}, {"name": ""}):
        assert client.put(f"/api/parent/investments/{item['id']}", json=body(**fields), headers=family["parent_h"]).status_code == 422
    assert client.put(f"/api/parent/investments/{item['id']}", json={"name": "Only a name"}, headers=family["parent_h"]).status_code == 422
    assert listing(client, family)["items"] == [item]


def test_a_parent_removes_an_investment(client, family):
    item = create(client, family)
    other = create(client, family, name="Other")

    response = client.delete(f"/api/parent/investments/{item['id']}", headers=family["parent_h"])

    assert (response.status_code, set(response.json())) == (200, {"message"})
    assert [i["id"] for i in listing(client, family)["items"]] == [other["id"]]
    assert client.delete(f"/api/parent/investments/{item['id']}", headers=family["parent_h"]).status_code == 404


def test_only_parents_of_the_same_family_manage_investments(client, db, family):
    item = create(client, family)
    make_user(db, "dad", models.UserRole.parent)
    stranger = login(client, "dad")
    kid = family["kid_h"][0]

    assert client.get(invest_url(family), headers=stranger).status_code == 404
    assert client.post(invest_url(family), json=body(), headers=stranger).status_code == 404
    assert client.put(f"/api/parent/investments/{item['id']}", json=body(name="Mine now"), headers=stranger).status_code == 404
    assert client.delete(f"/api/parent/investments/{item['id']}", headers=stranger).status_code == 404
    assert client.put("/api/parent/investments/99999", json=body(), headers=family["parent_h"]).status_code == 404
    assert client.get(f"/api/parent/children/{family['parent']}/investments", headers=family["parent_h"]).status_code == 404

    assert client.get(invest_url(family), headers=kid).status_code == 403
    assert client.post(invest_url(family), json=body(), headers=kid).status_code == 403
    assert client.put(f"/api/parent/investments/{item['id']}", json=body(name="Mine now"), headers=kid).status_code == 403
    assert client.delete(f"/api/parent/investments/{item['id']}", headers=kid).status_code == 403
    assert client.get("/api/child/investments", headers=family["parent_h"]).status_code == 403
    assert client.get("/api/child/investments").status_code == 401
    assert client.get(invest_url(family)).status_code == 401
    assert listing(client, family)["items"] == [item]


def test_removing_a_kid_removes_their_investments(client, db, family):
    create(client, family)
    create(client, family, child=1)

    assert client.delete(f"/api/parent/members/{family['kids'][0]}", headers=family["parent_h"]).status_code == 200

    assert db.query(models.Investment).count() == 1


def test_the_default_today_is_the_utc_date(client, family):
    today = crud.today()
    assert today == crud.utcnow().date()
    started = today - timedelta(days=73)

    item = create(client, family, start_date=started.isoformat(), end_date=(started + timedelta(days=365)).isoformat())

    assert figures(item) == ("running", 20, 1020, 1100)
