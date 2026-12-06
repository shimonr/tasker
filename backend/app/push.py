"""Web Push notifications, sent alongside the emails.

Delivery is best effort: a failed push is logged and never stops the request or cron run that caused it.
Push stays off until both VAPID keys are set in the environment.
"""

import json
import logging
import os
from concurrent.futures import ThreadPoolExecutor

from pywebpush import WebPushException, webpush

from . import database, models, schemas
from .mailer import app_base_url

logger = logging.getLogger("tasker.push")
TIMEOUT_SECONDS = 5  # a push service that does not answer in time is given up on
_executor = ThreadPoolExecutor(max_workers=4, thread_name_prefix="push")


def _keys() -> tuple[str, str] | None:
    public, private = os.getenv("VAPID_PUBLIC_KEY"), os.getenv("VAPID_PRIVATE_KEY")
    return (public, private) if public and private else None


def public_key() -> str | None:
    """The key browsers subscribe with, or None when push is not configured."""
    keys = _keys()
    return keys[0] if keys else None


def _deliver(user_id: int, payload: str, private_key: str, claims: dict) -> None:
    """Send to each of the user's devices. The database is used only before and after the network calls, never during them."""
    db = database.SessionLocal()
    try:
        subscriptions = [(sub.id, sub.endpoint, sub.p256dh, sub.auth) for sub in db.query(models.PushSubscription).filter(models.PushSubscription.user_id == user_id).all()]
    finally:
        db.close()
    gone = []  # subscriptions to delete: expired devices and addresses that are not a push service
    for sub_id, endpoint, p256dh, auth in subscriptions:
        if not schemas.push_endpoint_allowed(endpoint):
            gone.append(sub_id)
            continue
        try:
            webpush(
                subscription_info={"endpoint": endpoint, "keys": {"p256dh": p256dh, "auth": auth}},
                data=payload,
                vapid_private_key=private_key,
                vapid_claims=claims,
                timeout=TIMEOUT_SECONDS,
            )
        except WebPushException as exc:
            if exc.response is not None and exc.response.status_code in (404, 410):
                gone.append(sub_id)  # the device unsubscribed or the subscription expired
            else:
                logger.warning("push to subscription %s failed: %s", sub_id, exc)
        except Exception:  # network errors and malformed keys must not fail the caller
            logger.exception("push to subscription %s failed", sub_id)
    if gone:
        db = database.SessionLocal()
        try:
            db.query(models.PushSubscription).filter(models.PushSubscription.id.in_(gone)).delete()
            db.commit()
        finally:
            db.close()


def _deliver_safely(*args) -> None:
    try:
        _deliver(*args)
    except Exception:  # runs on a worker thread: nothing may escape
        logger.exception("push delivery failed")


def notify(user_id: int, title: str, body: str, path: str) -> None:
    """Show a notification on every device the user has subscribed. `path` is relative to the app's base URL.
    The sending happens on a small pool of its own, so slow push services can never use up the server's threads."""
    keys = _keys()
    if not keys:
        return
    payload = json.dumps({"title": title, "body": body, "url": f"{app_base_url()}{path}"})
    claims = {"sub": "mailto:" + os.getenv("ADMIN_EMAIL", "admin@example.com")}
    _executor.submit(_deliver_safely, user_id, payload, keys[1], claims)
