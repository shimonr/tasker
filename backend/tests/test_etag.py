import hashlib
import re

STRONG_ETAG = re.compile(r'^"[0-9a-f]{64}"$')


def test_a_get_returns_a_strong_etag_of_its_body_and_a_matching_tag_gets_304(client, family):
    headers = family["parent_h"]
    first = client.get("/api/parent/rewards", headers=headers)
    assert first.status_code == 200
    etag = first.headers["ETag"]
    assert STRONG_ETAG.match(etag)
    assert etag == f'"{hashlib.sha256(first.content).hexdigest()}"'
    assert first.headers["Cache-Control"] == "private, no-store"

    again = client.get("/api/parent/rewards", headers={**headers, "If-None-Match": etag})

    assert again.status_code == 304
    assert again.content == b""
    assert again.headers["ETag"] == etag
    assert again.headers["Cache-Control"] == "private, no-store"


def test_a_change_in_the_data_gives_a_new_tag_and_the_old_tag_is_answered_in_full(client, family):
    headers = family["parent_h"]
    old = client.get("/api/parent/rewards", headers=headers).headers["ETag"]
    client.post("/api/parent/rewards", json={"name": "Pizza night", "cost": 5}, headers=headers)

    changed = client.get("/api/parent/rewards", headers={**headers, "If-None-Match": old})

    assert changed.status_code == 200
    assert changed.headers["ETag"] != old
    assert [r["name"] for r in changed.json()] == ["Pizza night"]


def test_a_list_of_tags_matches_when_one_of_them_is_current(client, family):
    headers = family["parent_h"]
    etag = client.get("/api/parent/rewards", headers=headers).headers["ETag"]

    response = client.get("/api/parent/rewards", headers={**headers, "If-None-Match": f'"stale", {etag}'})

    assert response.status_code == 304


def test_each_user_gets_a_tag_for_their_own_data(client, family):
    parent_tag = client.get("/api/me", headers=family["parent_h"]).headers["ETag"]
    kid_tag = client.get("/api/me", headers=family["kid_h"][0]).headers["ETag"]

    assert parent_tag != kid_tag
    assert client.get("/api/me", headers={**family["kid_h"][0], "If-None-Match": parent_tag}).status_code == 200


def test_only_successful_gets_are_tagged(client, family):
    headers = family["parent_h"]
    assert "ETag" not in client.get("/api/parent/rewards/999/nope", headers=headers).headers
    assert "ETag" not in client.post("/api/parent/rewards", json={"name": "Pizza night", "cost": 5}, headers=headers).headers
    assert "ETag" not in client.put("/api/me/profile", json={"full_name": "Mum"}, headers=headers).headers
    assert "ETag" not in client.get("/api/parent/rewards", headers={"Authorization": "Bearer nope"}).headers


def test_a_post_with_a_matching_tag_is_still_performed(client, family):
    headers = family["parent_h"]
    etag = client.get("/api/parent/rewards", headers=headers).headers["ETag"]

    response = client.post("/api/parent/rewards", json={"name": "Pizza night", "cost": 5}, headers={**headers, "If-None-Match": etag})

    assert response.status_code == 200
    assert [r["name"] for r in client.get("/api/parent/rewards", headers=headers).json()] == ["Pizza night"]


def test_public_gets_are_tagged_too(client):
    response = client.get("/api/health")
    assert response.status_code == 200 and STRONG_ETAG.match(response.headers["ETag"])
    assert client.get("/api/health", headers={"If-None-Match": response.headers["ETag"]}).status_code == 304
