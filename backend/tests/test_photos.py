import pytest

from app import models
from conftest import login, make_user

PNG = "data:image/png;base64,iVBORw0KGgo="


def test_a_user_uploads_a_photo_that_everyone_in_the_family_sees(client, family):
    response = client.put("/api/me/photo", json={"data_url": PNG}, headers=family["kid_h"][0])

    assert response.status_code == 200, response.text
    assert response.json()["avatar_photo"] == PNG
    listed = {m["id"]: m for m in client.get("/api/family", headers=family["parent_h"]).json()["members"]}
    assert listed[family["kids"][0]]["avatar_photo"] == PNG


def test_removing_the_photo_goes_back_to_the_emoji_avatar(client, family):
    client.put("/api/me/photo", json={"data_url": PNG}, headers=family["kid_h"][0])

    response = client.delete("/api/me/photo", headers=family["kid_h"][0])

    assert response.status_code == 200 and response.json()["avatar_photo"] is None
    assert client.get("/api/me", headers=family["kid_h"][0]).json()["avatar_photo"] is None


@pytest.mark.parametrize(
    "data_url",
    [
        "data:text/html;base64,PGgxPg==",
        "https://example.com/me.png",
        "data:image/svg+xml;base64,PHN2Zz4=",
        "data:image/png;base64," + "A" * 300_000,
    ],
)
def test_only_small_jpeg_png_or_webp_pictures_are_accepted(client, family, data_url):
    assert client.put("/api/me/photo", json={"data_url": data_url}, headers=family["kid_h"][0]).status_code == 422
    assert client.get("/api/me", headers=family["kid_h"][0]).json()["avatar_photo"] is None


def test_photos_need_sign_in(client):
    assert client.put("/api/me/photo", json={"data_url": PNG}).status_code == 401
    assert client.delete("/api/me/photo").status_code == 401


def test_a_jpeg_and_a_webp_are_accepted(client, family):
    for data_url in ("data:image/jpeg;base64,/9j/4A==", "data:image/webp;base64,UklGRg=="):
        assert client.put("/api/me/photo", json={"data_url": data_url}, headers=family["parent_h"]).json()["avatar_photo"] == data_url


# ---------------------------------------------------------------- family photo


def test_a_parent_sets_the_family_photo_and_everyone_in_the_family_gets_it(client, family):
    response = client.put("/api/parent/family/photo", json={"data_url": PNG}, headers=family["parent_h"])

    assert response.status_code == 200, response.text
    assert (response.json()["name"], response.json()["avatar_photo"], len(response.json()["members"])) == ("Smiths", PNG, 4)
    assert client.get("/api/family", headers=family["parent_h"]).json()["avatar_photo"] == PNG
    assert client.get("/api/me", headers=family["kid_h"][0]).json()["family_photo"] == PNG


def test_the_family_photo_is_not_repeated_on_every_member(client, family):
    client.put("/api/parent/family/photo", json={"data_url": PNG}, headers=family["parent_h"])

    members = client.get("/api/family", headers=family["parent_h"]).json()["members"]

    assert all(member["avatar_photo"] != PNG for member in members)
    assert all("family_photo" not in member for member in members)


def test_removing_the_family_photo_returns_the_family_view(client, family):
    client.put("/api/parent/family/photo", json={"data_url": PNG}, headers=family["parent_h"])

    response = client.delete("/api/parent/family/photo", headers=family["parent_h"])

    assert response.status_code == 200, response.text
    assert response.json()["avatar_photo"] is None and response.json()["name"] == "Smiths"
    assert client.get("/api/family", headers=family["parent_h"]).json()["avatar_photo"] is None
    assert client.get("/api/me", headers=family["kid_h"][0]).json()["family_photo"] is None


def test_only_parents_change_the_family_photo(client, family):
    assert client.put("/api/parent/family/photo", json={"data_url": PNG}, headers=family["kid_h"][0]).status_code == 403
    assert client.delete("/api/parent/family/photo", headers=family["kid_h"][0]).status_code == 403
    assert client.get("/api/family", headers=family["kid_h"][0]).status_code == 403
    assert client.get("/api/me", headers=family["kid_h"][0]).json()["family_photo"] is None


@pytest.mark.parametrize(
    "data_url",
    [
        "data:text/html;base64,PGgxPg==",
        "https://example.com/family.png",
        "data:image/svg+xml;base64,PHN2Zz4=",
        "data:image/png;base64," + "A" * 300_000,
    ],
)
def test_the_family_photo_must_be_a_small_jpeg_png_or_webp(client, family, data_url):
    assert client.put("/api/parent/family/photo", json={"data_url": data_url}, headers=family["parent_h"]).status_code == 422
    assert client.get("/api/family", headers=family["parent_h"]).json()["avatar_photo"] is None


def test_a_personal_photo_and_the_family_photo_are_separate(client, family):
    client.put("/api/me/photo", json={"data_url": PNG}, headers=family["kid_h"][0])

    assert client.get("/api/me", headers=family["kid_h"][0]).json()["family_photo"] is None
    client.put("/api/parent/family/photo", json={"data_url": "data:image/webp;base64,UklGRg=="}, headers=family["parent_h"])
    assert client.get("/api/me", headers=family["kid_h"][0]).json()["avatar_photo"] == PNG


def test_other_families_and_admins_have_no_family_photo(client, db, family):
    client.put("/api/parent/family/photo", json={"data_url": PNG}, headers=family["parent_h"])
    make_user(db, "dad", models.UserRole.parent)
    make_user(db, "boss", models.UserRole.admin)

    assert client.get("/api/me", headers=login(client, "dad")).json()["family_photo"] is None
    admin_me = client.get("/api/me", headers=login(client, "boss")).json()
    assert admin_me["family_photo"] is None and admin_me["family_id"] is None
