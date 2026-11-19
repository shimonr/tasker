import pytest

from conftest import login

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
