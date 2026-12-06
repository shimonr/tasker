from datetime import timedelta

import jwt
import pytest

from app import auth, crud, deps, main, models
from app.timeutil import utcnow
from conftest import PASSWORD, login, make_user


def bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


# ---------------------------------------------------------------- login & tokens


def test_login_by_email_or_username_case_insensitive(client, db):
    make_user(db, "kid", models.UserRole.child)
    assert client.get("/api/me", headers=login(client, "KID@example.com")).json()["username"] == "kid"
    me = client.get("/api/me", headers=login(client, " Kid ")).json()
    assert me["role"] == "child"
    assert "password" not in str(me)  # no plaintext or hashed password leaks


def test_wrong_passwords_are_slowed_down_not_locked_out_for_long(client, db, monkeypatch):
    now = [1000.0]
    monkeypatch.setattr(auth, "_now", lambda: now[0])
    make_user(db, "kid", models.UserRole.child)
    for _ in range(5):
        assert client.post("/api/token", data={"username": "kid", "password": "nope"}).status_code == 401
    # After the fifth failure even the right password waits: 1 second, then 2, 4... never more than a minute.
    response = client.post("/api/token", data={"username": "kid", "password": PASSWORD})
    assert response.status_code == 429 and response.headers["Retry-After"] == "1"
    assert "1 seconds" in response.json()["detail"]
    now[0] += 1.5
    assert client.post("/api/token", data={"username": "kid", "password": "nope"}).status_code == 401  # failure 6
    assert client.post("/api/token", data={"username": "kid", "password": PASSWORD}).headers["Retry-After"] == "2"
    now[0] += 2.5
    login(client, "kid")  # the owner is back in after a couple of seconds, and the success clears the count
    assert client.post("/api/token", data={"username": "kid", "password": "nope"}).status_code == 401
    assert client.post("/api/token", data={"username": "kid", "password": PASSWORD}).status_code == 200


def test_the_delay_between_failures_grows_to_a_minute_and_no_further(client, db, monkeypatch):
    now = [1000.0]
    monkeypatch.setattr(auth, "_now", lambda: now[0])
    kid = make_user(db, "kid", models.UserRole.child)
    waits = []
    for _ in range(12):
        client.post("/api/token", data={"username": "kid", "password": "nope"})
        waits.append(auth.login_limiter.retry_after(f"user:{kid.id}"))
        assert auth.login_limiter.is_blocked(f"user:{kid.id}") == bool(waits[-1])
        now[0] += 70
    assert waits == [0, 0, 0, 0, 1, 2, 4, 8, 16, 32, 60, 60]


def test_a_stranger_cannot_lock_the_owner_out_for_long(client, db, monkeypatch):
    now = [1000.0]
    monkeypatch.setattr(auth, "_now", lambda: now[0])
    make_user(db, "kid", models.UserRole.child)
    for _ in range(40):
        client.post("/api/token", data={"username": "kid", "password": "nope"})
        now[0] += 10
    now[0] += 61  # the longest wait is a minute
    login(client, "kid")


def test_the_email_and_the_username_of_one_account_share_one_counter(client, db):
    make_user(db, "kid", models.UserRole.child)
    for name in ("kid", "KID@example.com", "kid", "kid@example.com", "Kid"):
        assert client.post("/api/token", data={"username": name, "password": "nope"}).status_code == 401
    # Five guesses in total, however the account was named, and the sixth is refused for both names.
    for name in ("kid", "kid@example.com"):
        assert client.post("/api/token", data={"username": name, "password": PASSWORD}).status_code == 429


def test_unknown_names_are_counted_under_a_hash_never_the_typed_text(client):
    typed = "nobody-" + "x" * 200
    for _ in range(5):
        assert client.post("/api/token", data={"username": typed, "password": "nope"}).status_code == 401
    assert client.post("/api/token", data={"username": typed.upper(), "password": "nope"}).status_code == 429
    keys = list(auth.login_limiter._hits)
    assert len(keys) == 1 and typed not in keys[0] and len(keys[0]) < 40


def test_a_very_long_name_is_refused_before_anything_is_stored(client):
    response = client.post("/api/token", data={"username": "a" * 255, "password": "nope"})
    assert response.status_code == 422
    assert auth.login_limiter._hits == {} and auth.login_ip_limiter._hits == {}
    assert client.post("/api/token", data={"username": "a" * 254, "password": "nope"}).status_code == 401


def test_one_address_is_stopped_after_30_failed_logins_whoever_they_try(client, db):
    make_user(db, "kid", models.UserRole.child)
    for index in range(30):
        assert client.post("/api/token", data={"username": f"ghost{index}", "password": "nope"}).status_code == 401
    blocked = client.post("/api/token", data={"username": "kid", "password": PASSWORD})
    assert blocked.status_code == 429 and int(blocked.headers["Retry-After"]) > 0


def test_the_real_client_address_comes_from_the_proxy_only(db):
    from fastapi.testclient import TestClient

    make_user(db, "kid", models.UserRole.child)
    behind_proxy = TestClient(main.app, client=("172.18.0.5", 5000))
    for index in range(30):
        behind_proxy.post("/api/token", data={"username": f"ghost{index}", "password": "nope"}, headers={"X-Real-IP": "203.0.113.7"})
    # Another real client behind the same proxy is not affected...
    assert behind_proxy.post("/api/token", data={"username": "kid", "password": PASSWORD}, headers={"X-Real-IP": "203.0.113.8"}).status_code == 200
    # ...but the first one is.
    assert behind_proxy.post("/api/token", data={"username": "kid", "password": PASSWORD}, headers={"X-Real-IP": "203.0.113.7"}).status_code == 429
    assert set(auth.login_ip_limiter._hits) == {"203.0.113.7"}


@pytest.mark.parametrize(
    "peer, header, expected",
    [
        ("172.18.0.5", "203.0.113.7", "203.0.113.7"),  # a private peer is the proxy: trust X-Real-IP
        ("127.0.0.1", "2001:db8::1", "2001:db8::1"),
        ("169.254.1.1", "203.0.113.7", "203.0.113.7"),
        ("8.8.8.8", "198.51.100.1", "8.8.8.8"),  # a public peer is the client itself: the header is a lie
        ("172.18.0.5", None, "172.18.0.5"),
        ("172.18.0.5", "not-an-ip", "172.18.0.5"),
        ("testclient", "203.0.113.7", "testclient"),
    ],
)
def test_client_ip_helper(peer, header, expected):
    from starlette.requests import Request

    headers = [(b"x-real-ip", header.encode())] if header else []
    request = Request({"type": "http", "headers": headers, "client": (peer, 1234)})
    assert deps.client_ip(request) == expected
    assert deps.client_ip(Request({"type": "http", "headers": []})) == "unknown"


def test_the_limiter_keeps_at_most_10000_keys_and_sweeps_stale_ones(monkeypatch):
    limiter = auth.RateLimiter(max_attempts=3, window_seconds=60, max_keys=50)
    now = [1000.0]
    monkeypatch.setattr(auth, "_now", lambda: now[0])
    for index in range(80):
        limiter.hit(f"k{index}")
    assert len(limiter._hits) == 50 and "k0" not in limiter._hits and "k79" in limiter._hits  # the oldest were evicted
    assert auth.login_limiter.max_keys == 10_000
    now[0] += 120
    for index in range(auth.RateLimiter.SWEEP_EVERY):  # every 200th hit sweeps what has expired
        limiter.hit("same")
    assert list(limiter._hits) == ["same"]


def test_successful_login_resets_failure_count(client, db):
    make_user(db, "kid", models.UserRole.child)
    for _ in range(4):
        client.post("/api/token", data={"username": "kid", "password": "nope"})
    login(client, "kid")
    for _ in range(4):
        client.post("/api/token", data={"username": "kid", "password": "nope"})
    login(client, "kid")


def test_rate_limiter_window_expires(monkeypatch):
    limiter = auth.RateLimiter(max_attempts=2, window_seconds=60)
    now = [1000.0]
    monkeypatch.setattr(auth.time, "monotonic", lambda: now[0])
    assert not limiter.is_blocked("k")
    limiter.hit("k")
    limiter.hit("k")
    assert limiter.is_blocked("k")
    now[0] += 61
    assert not limiter.is_blocked("k")
    assert limiter._hits == {}  # expired keys are dropped, not leaked


@pytest.mark.parametrize(
    "token",
    [
        "not-a-jwt",
        jwt.encode({"type": "access", "ver": 0}, "x", algorithm="HS256"),  # wrong signature
        "missing-sub",
        "non-int-sub",
        "reset-token",
        "expired",
    ],
)
def test_invalid_tokens_are_rejected(client, db, token):
    user = make_user(db, "kid", models.UserRole.child)
    key, alg = auth.SECRET_KEY, auth.ALGORITHM
    crafted = {
        "missing-sub": jwt.encode({"type": "access", "ver": 0}, key, algorithm=alg),
        "non-int-sub": jwt.encode({"type": "access", "ver": 0, "sub": "abc"}, key, algorithm=alg),
        "reset-token": auth.create_reset_token(user.id, 0),
        "expired": jwt.encode({"type": "access", "ver": 0, "sub": str(user.id), "exp": utcnow() - timedelta(minutes=1)}, key, algorithm=alg),
    }
    response = client.get("/api/me", headers=bearer(crafted.get(token, token)))
    assert response.status_code == 401
    assert response.headers["www-authenticate"] == "Bearer"


def test_token_of_deleted_user_is_rejected(client, db):
    user = make_user(db, "kid", models.UserRole.child)
    headers = login(client, "kid")
    db.delete(user)
    db.commit()
    assert client.get("/api/me", headers=headers).status_code == 401


def test_password_reset_by_admin_revokes_existing_sessions(client, db):
    make_user(db, "boss", models.UserRole.admin)
    make_user(db, "kid", models.UserRole.child)
    kid_headers = login(client, "kid")
    response = client.post(
        "/api/admin/reset-password", json={"email": "kid@example.com", "new_password": "brand-new-pass"}, headers=login(client, "boss")
    )
    assert response.status_code == 200
    assert client.get("/api/me", headers=kid_headers).status_code == 401
    login(client, "kid", "brand-new-pass")


# ---------------------------------------------------------------- forgot / reset password


def test_forgot_password_emails_a_working_one_time_link(client, db, sent_emails):
    make_user(db, "kid", models.UserRole.child, full_name="Kiddo")
    response = client.post("/api/auth/forgot-password", json={"email": "KID@example.com"})
    assert response.status_code == 200
    [(kind, (email, name, token))] = sent_emails
    assert (kind, email, name) == ("send_password_reset", "kid@example.com", "Kiddo")

    assert client.post("/api/auth/reset-password", json={"token": token, "new_password": "short"}).status_code == 422
    assert client.post("/api/auth/reset-password", json={"token": token, "new_password": "my-new-secret"}).status_code == 200
    login(client, "kid", "my-new-secret")
    # The link cannot be reused once the password changed.
    reused = client.post("/api/auth/reset-password", json={"token": token, "new_password": "another-secret"})
    assert reused.status_code == 400


def test_forgot_password_does_not_reveal_unknown_accounts(client, sent_emails):
    known = client.post("/api/auth/forgot-password", json={"email": "ghost@example.com"})
    assert known.status_code == 200
    assert known.json()["message"].startswith("If that account exists")
    assert sent_emails == []


def test_forgot_password_is_rate_limited_per_email(client, db, sent_emails):
    make_user(db, "kid", models.UserRole.child)
    for _ in range(5):
        assert client.post("/api/auth/forgot-password", json={"email": "kid@example.com"}).status_code == 200
    assert len(sent_emails) == 3


@pytest.mark.parametrize("case", ["garbage", "access-token", "deleted-user", "no-sub"])
def test_reset_password_rejects_bad_tokens(client, db, case):
    user = make_user(db, "kid", models.UserRole.child)
    tokens = {
        "garbage": "garbage",
        "access-token": auth.create_access_token(user.id, "child", 0),
        "deleted-user": auth.create_reset_token(9999, 0),
        "no-sub": jwt.encode({"type": "reset", "ver": 0}, auth.SECRET_KEY, algorithm=auth.ALGORITHM),
    }
    response = client.post("/api/auth/reset-password", json={"token": tokens[case], "new_password": "my-new-secret"})
    assert response.status_code == 400
    assert response.json()["detail"] == "This reset link is invalid or has expired."


# ---------------------------------------------------------------- admin


@pytest.fixture()
def admin_h(db, client):
    make_user(db, "boss", models.UserRole.admin)
    return login(client, "boss")


def test_admin_creates_user_and_welcome_email_is_sent(client, db, admin_h, sent_emails):
    family_id = crud.create_family(db, "Kids club").id
    response = client.post(
        "/api/admin/users",
        json={"email": "new@example.com", "username": "  ", "full_name": "New Kid", "role": "child", "password": "long-enough", "family_id": family_id},
        headers=admin_h,
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["username"] is None  # blank usernames are stored as NULL, not ""
    assert body["created_at"].endswith(("Z", "+00:00"))
    assert sent_emails == [("send_welcome", ("new@example.com", "New Kid", "child"))]
    # A second user without username must not collide on "".
    second = client.post(
        "/api/admin/users", json={"email": "new2@example.com", "username": "", "role": "child", "password": "long-enough", "family_id": family_id}, headers=admin_h
    )
    assert second.status_code == 200


@pytest.mark.parametrize(
    "payload, status",
    [
        ({"email": "boss@example.com", "role": "child", "password": "long-enough"}, 400),
        ({"email": "x@example.com", "username": "BOSS", "role": "child", "password": "long-enough"}, 400),
        ({"email": "x@example.com", "role": "child", "password": "short"}, 422),
        ({"email": "not-an-email", "role": "child", "password": "long-enough"}, 422),
    ],
)
def test_admin_create_user_validation(client, admin_h, payload, status):
    assert client.post("/api/admin/users", json=payload, headers=admin_h).status_code == status


def test_admin_lists_and_updates_users(client, db, admin_h):
    kid = make_user(db, "kid", models.UserRole.child)
    make_user(db, "other", models.UserRole.child)
    assert {u["username"] for u in client.get("/api/admin/users", headers=admin_h).json()} == {"boss", "kid", "other"}

    response = client.put(f"/api/admin/users/{kid.id}", json={"full_name": "Kid Renamed", "username": "kid"}, headers=admin_h)
    assert response.status_code == 200
    assert response.json()["full_name"] == "Kid Renamed"

    taken = client.put(f"/api/admin/users/{kid.id}", json={"email": "other@example.com"}, headers=admin_h)
    assert taken.status_code == 400
    assert client.put("/api/admin/users/9999", json={"full_name": "x"}, headers=admin_h).status_code == 404


def test_admin_cannot_demote_or_delete_themselves(client, db, admin_h):
    me = client.get("/api/me", headers=admin_h).json()
    assert client.put(f"/api/admin/users/{me['id']}", json={"role": "parent"}, headers=admin_h).status_code == 400
    assert client.put(f"/api/admin/users/{me['id']}", json={"role": "admin", "full_name": "Boss"}, headers=admin_h).status_code == 200
    assert client.delete(f"/api/admin/users/{me['id']}", headers=admin_h).status_code == 400
    assert client.delete("/api/admin/users/9999", headers=admin_h).status_code == 404


def test_admin_reset_password_validation(client, admin_h):
    unknown = client.post("/api/admin/reset-password", json={"email": "ghost@example.com", "new_password": "long-enough"}, headers=admin_h)
    assert unknown.status_code == 404
    short = client.post("/api/admin/reset-password", json={"email": "boss@example.com", "new_password": "123"}, headers=admin_h)
    assert short.status_code == 422


def test_deleting_users_removes_their_tasks_and_history(client, db, admin_h, family):
    task = client.post(
        "/api/parent/tasks", json={"title": "Dishes", "assignee_ids": family["kids"][:2]}, headers=family["parent_h"]
    ).json()
    daily = client.post(
        "/api/parent/tasks",
        json={"title": "Bed", "task_type": "recurring", "recurrence": "daily", "assignee_ids": [family["kids"][0]]},
        headers=family["parent_h"],
    ).json()
    client.post(f"/api/child/tasks/{task['id']}/complete", headers=family["kid_h"][0])
    client.post(f"/api/occurrences/{daily['occurrences'][0]['id']}/complete", headers=family["kid_h"][0])

    assert client.delete(f"/api/admin/users/{family['kids'][0]}", headers=admin_h).status_code == 200
    remaining = client.get("/api/parent/tasks", headers=family["parent_h"]).json()
    assert [a["child_id"] for a in remaining[1]["assignments"]] == [family["kids"][1]]
    assert remaining[0]["occurrences"][0]["completed_by"] is None

    # The last parent of a family that still has kids cannot be removed; once the kids are gone the family is just an empty shell.
    refused = client.delete(f"/api/admin/users/{family['parent']}", headers=admin_h)
    assert refused.status_code == 400 and "last parent" in refused.json()["detail"]
    assert db.query(models.Task).count() == 2
    for kid in family["kids"][1:]:
        assert client.delete(f"/api/admin/users/{kid}", headers=admin_h).status_code == 200
    assert client.delete(f"/api/admin/users/{family['parent']}", headers=admin_h).status_code == 200
    assert db.query(models.Task).count() == 0
    assert db.query(models.TaskEvent).count() == 0


@pytest.mark.parametrize(
    "method, path",
    [("get", "/api/admin/users"), ("get", "/api/parent/tasks"), ("get", "/api/child/tasks")],
)
def test_role_checks(client, db, method, path):
    make_user(db, "stranger", models.UserRole.admin if "admin" not in path else models.UserRole.parent)
    assert getattr(client, method)(path, headers=login(client, "stranger")).status_code == 403
    assert getattr(client, method)(path).status_code == 401
