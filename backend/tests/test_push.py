import json
from datetime import timedelta
from types import SimpleNamespace

import pytest
import requests
from pywebpush import WebPushException

from app import database, mailer, models, push
from app.timeutil import utcnow
from conftest import login, make_user


class InlineExecutor:
    """Runs a push at once on the calling thread, so a test can look at the result straight away."""

    def submit(self, function, *args):
        function(*args)


@pytest.fixture()
def pushes(monkeypatch):
    """Record web pushes instead of sending them. Add an endpoint to `failures` to make its send raise."""
    sent = []
    failures = {}

    def fake_webpush(subscription_info, data, vapid_private_key, vapid_claims, timeout):
        endpoint = subscription_info["endpoint"]
        if endpoint in failures:
            raise failures[endpoint]
        sent.append({"endpoint": endpoint, "payload": json.loads(data), "claims": vapid_claims, "key": vapid_private_key, "timeout": timeout})

    monkeypatch.setattr(push, "webpush", fake_webpush)
    monkeypatch.setattr(push, "_executor", InlineExecutor())
    monkeypatch.setenv("VAPID_PUBLIC_KEY", "public-key")
    monkeypatch.setenv("VAPID_PRIVATE_KEY", "private-key")
    monkeypatch.setenv("APP_BASE_URL", "https://shimonr.com/tasker/")
    monkeypatch.setenv("ADMIN_EMAIL", "shimonro@hotmail.com")
    return sent, failures


def subscribe(client, headers, endpoint):
    body = {"endpoint": endpoint, "keys": {"p256dh": f"{endpoint}-p256dh", "auth": f"{endpoint}-auth"}}
    response = client.post("/api/me/push-subscriptions", json=body, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def unsubscribe(client, headers, endpoint):
    response = client.request("DELETE", "/api/me/push-subscriptions", json={"endpoint": endpoint}, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def endpoints_in_db(db):
    return sorted(sub.endpoint for sub in db.query(models.PushSubscription).all())


def test_config_offers_the_public_key_only_when_push_is_set_up(client, family, monkeypatch):
    assert client.get("/api/push/config", headers=family["kid_h"][0]).json() == {"public_key": None}
    monkeypatch.setenv("VAPID_PUBLIC_KEY", "public-key")
    assert client.get("/api/push/config", headers=family["kid_h"][0]).json() == {"public_key": None}
    monkeypatch.setenv("VAPID_PRIVATE_KEY", "private-key")
    assert client.get("/api/push/config", headers=family["kid_h"][0]).json() == {"public_key": "public-key"}


def test_config_requires_sign_in(client):
    assert client.get("/api/push/config").status_code == 401


def test_each_endpoint_is_stored_once_and_unsubscribing_only_affects_the_signed_in_user(client, family, db):
    ann_h, ben_h = family["kid_h"][0], family["kid_h"][1]
    subscribe(client, ann_h, "https://fcm.googleapis.com/fcm/send/ann-phone")
    subscribe(client, ann_h, "https://fcm.googleapis.com/fcm/send/ann-phone")
    subscribe(client, ann_h, "https://fcm.googleapis.com/fcm/send/ann-laptop")
    assert endpoints_in_db(db) == ["https://fcm.googleapis.com/fcm/send/ann-laptop", "https://fcm.googleapis.com/fcm/send/ann-phone"]

    # A shared device: once Ben signs in and subscribes, the endpoint belongs to Ben.
    subscribe(client, ben_h, "https://fcm.googleapis.com/fcm/send/ann-phone")
    assert unsubscribe(client, ann_h, "https://fcm.googleapis.com/fcm/send/ann-phone") == {"message": "Notifications are off for this device."}
    assert endpoints_in_db(db) == ["https://fcm.googleapis.com/fcm/send/ann-laptop", "https://fcm.googleapis.com/fcm/send/ann-phone"]

    unsubscribe(client, ben_h, "https://fcm.googleapis.com/fcm/send/ann-phone")
    assert endpoints_in_db(db) == ["https://fcm.googleapis.com/fcm/send/ann-laptop"]


def test_notify_sends_to_each_of_the_users_devices_and_no_one_else(client, family, pushes):
    sent, _ = pushes
    ann_h, ben_h = family["kid_h"][0], family["kid_h"][1]
    subscribe(client, ann_h, "https://fcm.googleapis.com/fcm/send/ann-phone")
    subscribe(client, ann_h, "https://fcm.googleapis.com/fcm/send/ann-laptop")
    subscribe(client, ben_h, "https://fcm.googleapis.com/fcm/send/ben-phone")

    push.notify(family["kids"][0], "Hi", "Body text", "/child")

    assert sorted(item["endpoint"] for item in sent) == ["https://fcm.googleapis.com/fcm/send/ann-laptop", "https://fcm.googleapis.com/fcm/send/ann-phone"]
    assert all(item["payload"] == {"title": "Hi", "body": "Body text", "url": "https://shimonr.com/tasker/child"} for item in sent)
    assert all(item["claims"] == {"sub": "mailto:shimonro@hotmail.com"} and item["key"] == "private-key" for item in sent)


def test_notify_does_nothing_until_push_is_configured(client, family, pushes, monkeypatch):
    sent, _ = pushes
    subscribe(client, family["kid_h"][0], "https://fcm.googleapis.com/fcm/send/ann-phone")
    monkeypatch.delenv("VAPID_PRIVATE_KEY")
    push.notify(family["kids"][0], "Hi", "Body", "/child")
    assert sent == []


def test_devices_that_are_gone_are_forgotten_and_other_failures_are_kept(client, family, db, pushes):
    sent, failures = pushes
    ann_h = family["kid_h"][0]
    for endpoint in ("gone", "server-error", "no-response", "crash"):
        subscribe(client, ann_h, f"https://fcm.googleapis.com/fcm/send/{endpoint}")
    failures["https://fcm.googleapis.com/fcm/send/gone"] = WebPushException("gone", response=SimpleNamespace(status_code=410))
    failures["https://fcm.googleapis.com/fcm/send/no-response"] = WebPushException("network")
    failures["https://fcm.googleapis.com/fcm/send/server-error"] = WebPushException("boom", response=SimpleNamespace(status_code=500))
    failures["https://fcm.googleapis.com/fcm/send/crash"] = RuntimeError("bad key")

    push.notify(family["kids"][0], "Hi", "Body", "/child")

    assert sent == []
    assert endpoints_in_db(db) == ["https://fcm.googleapis.com/fcm/send/crash", "https://fcm.googleapis.com/fcm/send/no-response", "https://fcm.googleapis.com/fcm/send/server-error"]


def test_assigning_a_task_pushes_the_child(client, family, pushes):
    sent, _ = pushes
    ann_h = family["kid_h"][0]
    subscribe(client, ann_h, "https://fcm.googleapis.com/fcm/send/ann-phone")

    client.post("/api/parent/tasks", json={"title": "Bins", "task_type": "adhoc", "assignee_ids": [family["kids"][0]]}, headers=family["parent_h"])

    assert [(item["endpoint"], item["payload"]["title"], item["payload"]["body"]) for item in sent] == [
        ("https://fcm.googleapis.com/fcm/send/ann-phone", "New mission! 🎯", "Mom gave you: Bins")
    ]


def test_passing_a_rotating_task_pushes_the_next_child_their_turn(client, family, pushes):
    sent, _ = pushes
    ann, ben = family["kids"][0], family["kids"][1]
    subscribe(client, family["kid_h"][1], "https://fcm.googleapis.com/fcm/send/ben-phone")
    task = client.post(
        "/api/parent/tasks",
        json={"title": "Trash", "task_type": "rotating", "assignee_ids": [ann, ben]},
        headers=family["parent_h"],
    ).json()
    sent.clear()

    client.post(f"/api/parent/tasks/{task['id']}/advance", headers=family["parent_h"])

    assert [(item["endpoint"], item["payload"]["title"], item["payload"]["body"]) for item in sent] == [
        ("https://fcm.googleapis.com/fcm/send/ben-phone", "It's your turn! 🔄", "Trash")
    ]


def test_finishing_a_task_pushes_the_parent_and_asks_for_approval_when_needed(client, family, pushes):
    sent, _ = pushes
    ann, ann_h = family["kids"][0], family["kid_h"][0]
    subscribe(client, family["parent_h"], "https://fcm.googleapis.com/fcm/send/mom-phone")
    plain = client.post("/api/parent/tasks", json={"title": "Bins", "task_type": "adhoc", "assignee_ids": [ann]}, headers=family["parent_h"]).json()
    checked = client.post(
        "/api/parent/tasks",
        json={"title": "Vacuum", "task_type": "adhoc", "assignee_ids": [ann], "requires_approval": True},
        headers=family["parent_h"],
    ).json()
    sent.clear()

    client.post(f"/api/child/tasks/{plain['id']}/complete", headers=ann_h)
    client.post(f"/api/child/tasks/{checked['id']}/complete", headers=ann_h)

    assert [item["payload"] for item in sent] == [
        {"title": "Mission done! 🎉", "body": "Ann finished Bins", "url": "https://shimonr.com/tasker/parent"},
        {"title": "Approval needed 👀", "body": "Ann finished Vacuum", "url": "https://shimonr.com/tasker/parent"},
    ]


def test_reminders_push_the_child_once_the_email_goes_out(client, family, pushes, monkeypatch):
    sent, _ = pushes
    ann_h = family["kid_h"][0]
    subscribe(client, ann_h, "https://fcm.googleapis.com/fcm/send/ann-phone")
    monkeypatch.setattr(mailer, "send_reminder", lambda email, name, title: True)
    monkeypatch.setenv("REMINDER_TOKEN", "cron-secret")
    soon = (utcnow() + timedelta(hours=3)).isoformat()
    client.post("/api/parent/tasks", json={"title": "Bins", "task_type": "adhoc", "assignee_ids": [family["kids"][0]], "due_date": soon}, headers=family["parent_h"])
    sent.clear()

    assert client.post("/api/internal/reminders", headers={"X-Reminder-Token": "cron-secret"}).json() == {"message": "Sent 1 reminders"}

    assert [(item["endpoint"], item["payload"]["title"], item["payload"]["body"]) for item in sent] == [
        ("https://fcm.googleapis.com/fcm/send/ann-phone", "Reminder ⏰", "Bins")
    ]


# ---------------------------------------------------------------- only real push services, bounded and time-limited


GOOD_ENDPOINTS = [
    "https://fcm.googleapis.com/fcm/send/abc123",
    "https://updates.push.services.mozilla.com/wpush/v2/abc123",
    "https://eu.push.services.mozilla.com/wpush/v2/abc123",
    "https://web.push.apple.com/QAbc123",
    "https://api.push.apple.com/3/device/abc123",
    "https://par02p.notify.windows.com/w/?token=BQYAAAB%2f",
    "https://fcm.googleapis.com:443/fcm/send/abc123",
]
BAD_ENDPOINTS = [
    "http://127.0.0.1:8000/hook",  # the attack: the server would post to its own network
    "https://127.0.0.1/hook",
    "https://localhost/hook",
    "https://169.254.169.254/latest/meta-data/",
    "http://fcm.googleapis.com/fcm/send/abc",  # not https
    "https://fcm.googleapis.com.evil.example/fcm/send/abc",
    "https://evil.example/fcm.googleapis.com",
    "https://fcm.googleapis.com@evil.example/x",
    "https://fcm.googleapis.com\\@evil.example/x",
    "https://fcm.googleapis.com:8443/x",
    "https://evilnotify.windows.com/x",
    "https://notify.windows.com/x",
    "ftp://fcm.googleapis.com/x",
    "fcm.googleapis.com/x",
]


def raw_subscribe(client, headers, endpoint):
    body = {"endpoint": endpoint, "keys": {"p256dh": "p", "auth": "a"}}
    return client.post("/api/me/push-subscriptions", json=body, headers=headers)


@pytest.mark.parametrize("endpoint", BAD_ENDPOINTS)
def test_an_address_that_is_not_a_push_service_is_refused_and_not_stored(client, family, db, endpoint):
    assert raw_subscribe(client, family["kid_h"][0], endpoint).status_code == 422
    assert endpoints_in_db(db) == []


@pytest.mark.parametrize("endpoint", GOOD_ENDPOINTS)
def test_the_addresses_of_the_real_push_services_are_accepted(client, family, endpoint):
    assert raw_subscribe(client, family["kid_h"][0], endpoint).status_code == 200


def test_a_stored_address_that_is_not_a_push_service_is_skipped_and_deleted(client, family, db, pushes):
    sent, _ = pushes
    subscribe(client, family["kid_h"][0], "https://fcm.googleapis.com/fcm/send/real")
    db.add(models.PushSubscription(user_id=family["kids"][0], endpoint="http://127.0.0.1:8000/hook", p256dh="p", auth="a"))
    db.add(models.PushSubscription(user_id=family["kids"][0], endpoint="https://evil.example/hook", p256dh="p", auth="a"))
    db.commit()

    push.notify(family["kids"][0], "Hi", "Body", "/child")

    assert [item["endpoint"] for item in sent] == ["https://fcm.googleapis.com/fcm/send/real"]
    assert endpoints_in_db(db) == ["https://fcm.googleapis.com/fcm/send/real"]


def test_a_push_waits_at_most_five_seconds_and_holds_no_database_session_while_it_waits(client, family, pushes, monkeypatch):
    sent, _ = pushes
    subscribe(client, family["kid_h"][0], "https://fcm.googleapis.com/fcm/send/real")
    open_sessions = []
    factory = database.SessionLocal

    def tracking_session():
        session = factory()
        open_sessions.append(session)
        close = session.close
        session.close = lambda: (open_sessions.remove(session), close())
        return session

    monkeypatch.setattr(database, "SessionLocal", tracking_session)
    during = []
    real_webpush = push.webpush
    monkeypatch.setattr(push, "webpush", lambda **kwargs: during.append(len(open_sessions)) or real_webpush(**kwargs))

    push.notify(family["kids"][0], "Hi", "Body", "/child")

    assert during == [0]  # no session was open while the network call ran
    assert [item["timeout"] for item in sent] == [5]
    assert open_sessions == []


def test_a_push_service_that_never_answers_does_not_break_the_rest(client, family, db, pushes):
    sent, failures = pushes
    for name in ("hangs", "fine"):
        subscribe(client, family["kid_h"][0], f"https://fcm.googleapis.com/fcm/send/{name}")
    failures["https://fcm.googleapis.com/fcm/send/hangs"] = requests.exceptions.ReadTimeout("no answer within 5 s")

    push.notify(family["kids"][0], "Hi", "Body", "/child")

    assert [item["endpoint"] for item in sent] == ["https://fcm.googleapis.com/fcm/send/fine"]
    assert len(endpoints_in_db(db)) == 2  # a slow service is not a reason to forget the device


def test_a_user_keeps_at_most_five_devices_and_the_oldest_makes_room(client, family, db):
    kid_h = family["kid_h"][0]
    for number in range(7):
        subscribe(client, kid_h, f"https://fcm.googleapis.com/fcm/send/device{number}")
    assert endpoints_in_db(db) == [f"https://fcm.googleapis.com/fcm/send/device{number}" for number in range(2, 7)]

    # Subscribing a device that is already there neither adds a row nor pushes anything else out.
    subscribe(client, kid_h, "https://fcm.googleapis.com/fcm/send/device2")
    assert len(endpoints_in_db(db)) == 5 and "https://fcm.googleapis.com/fcm/send/device2" in endpoints_in_db(db)
    # Other users have their own five.
    subscribe(client, family["kid_h"][1], "https://fcm.googleapis.com/fcm/send/ben")
    assert len(endpoints_in_db(db)) == 6


def test_a_device_taken_over_from_another_user_is_never_the_one_that_makes_room(client, family, db):
    ann_h, ben_h = family["kid_h"][0], family["kid_h"][1]
    subscribe(client, ann_h, "https://fcm.googleapis.com/fcm/send/shared")  # the oldest row of all
    for number in range(5):
        subscribe(client, ben_h, f"https://fcm.googleapis.com/fcm/send/ben{number}")

    subscribe(client, ben_h, "https://fcm.googleapis.com/fcm/send/shared")

    assert "https://fcm.googleapis.com/fcm/send/shared" in endpoints_in_db(db) and len(endpoints_in_db(db)) == 5


def test_pushes_go_through_a_small_pool_of_their_own(family, monkeypatch):
    from concurrent.futures import ThreadPoolExecutor
    import threading

    assert isinstance(push._executor, ThreadPoolExecutor) and push._executor._max_workers == 4
    monkeypatch.setenv("VAPID_PUBLIC_KEY", "public-key")
    monkeypatch.setenv("VAPID_PRIVATE_KEY", "private-key")
    seen = []
    done = threading.Event()
    monkeypatch.setattr(push, "_deliver", lambda *args: seen.append((threading.current_thread().name, args[0])) or done.set())

    push.notify(family["kids"][0], "Hi", "Body", "/child")

    assert done.wait(5) and seen[0][0].startswith("push") and seen[0][1] == family["kids"][0]


def test_a_failing_delivery_is_logged_and_never_raised(family, monkeypatch, caplog):
    def broken(*args):
        raise RuntimeError("database is down")

    monkeypatch.setattr(push, "_deliver", broken)
    with caplog.at_level("ERROR", logger="tasker.push"):
        push._deliver_safely(family["kids"][0], "{}", "private-key", {})
    assert "push delivery failed" in caplog.text
