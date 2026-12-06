import hashlib
import math
import os
import secrets
import threading
import time
from collections import deque
from datetime import timedelta
from typing import Optional

import jwt
from passlib.context import CryptContext

from .timeutil import utcnow

ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 60 * 24
RESET_TOKEN_EXPIRE_MINUTES = 60
# Never fall back to a well-known key. Without TASKER_SECRET_KEY the app replaces this
# per-process value with a random key persisted in the database at startup.
SECRET_KEY = os.getenv("TASKER_SECRET_KEY") or secrets.token_urlsafe(48)
# Production always uses 600,000 rounds. Only the test configuration lowers TASKER_PBKDF2_ROUNDS (to keep the suite fast).
PBKDF2_ROUNDS = int(os.getenv("TASKER_PBKDF2_ROUNDS") or 600_000)
# Hashes made with fewer rounds still verify, and are replaced by a stronger one at the next successful login.
pwd_context = CryptContext(
    schemes=["pbkdf2_sha256"],
    deprecated="auto",
    pbkdf2_sha256__default_rounds=PBKDF2_ROUNDS,
    pbkdf2_sha256__min_desired_rounds=PBKDF2_ROUNDS,
)


def get_password_hash(password: str) -> str:
    return pwd_context.hash(password)


# Checked when there is no user (or no usable hash), so a login costs the same either way.
DUMMY_HASH = get_password_hash(secrets.token_urlsafe(16))


def verify_and_upgrade(plain_password: str, hashed_password: Optional[str]) -> tuple[bool, Optional[str]]:
    """Check a password. Returns (matches, stronger hash to store instead, or None).
    A missing or unreadable hash is checked against the dummy hash and never matches."""
    try:
        return pwd_context.verify_and_update(plain_password, hashed_password)
    except (ValueError, TypeError):
        pwd_context.verify(plain_password, DUMMY_HASH)
        return False, None


def verify_password(plain_password: str, hashed_password: str) -> bool:
    return verify_and_upgrade(plain_password, hashed_password)[0]


def _encode(user_id: int, token_version: int, token_type: str, expires: timedelta, extra: Optional[dict] = None) -> str:
    payload = {"sub": str(user_id), "ver": token_version, "type": token_type, "exp": utcnow() + expires}
    payload.update(extra or {})
    return jwt.encode(payload, SECRET_KEY, algorithm=ALGORITHM)


def create_access_token(user_id: int, role: str, token_version: int) -> str:
    return _encode(user_id, token_version, "access", timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES), {"role": role})


def email_claim(email: str) -> str:
    return hashlib.sha256(email.lower().encode()).hexdigest()[:16]


def create_verify_token(user_id: int, token_version: int, email: str) -> str:
    """A verification link only works for the address it was sent to."""
    return _encode(user_id, token_version, "verify", timedelta(days=3), {"em": email_claim(email)})


def create_reset_token(user_id: int, token_version: int) -> str:
    return _encode(user_id, token_version, "reset", timedelta(minutes=RESET_TOKEN_EXPIRE_MINUTES))


def decode_token(token: str, expected_type: str) -> dict:
    payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
    if payload.get("type") != expected_type:
        raise jwt.InvalidTokenError("Unexpected token type")
    return payload


def _now() -> float:
    return time.monotonic()


class RateLimiter:
    """Small in-memory sliding-window limiter (per process, so it resets on restart and is not shared between workers).
    Memory stays bounded: stale keys are swept every SWEEP_EVERY hits and at most `max_keys` keys are kept (oldest evicted)."""

    SWEEP_EVERY = 200

    def __init__(self, max_attempts: int, window_seconds: int, max_keys: int = 10_000, history: Optional[int] = None):
        self.max_attempts = max_attempts
        self.window_seconds = window_seconds
        self.max_keys = max_keys
        self.history = history or max_attempts
        self._hits: dict[str, deque] = {}
        self._calls = 0
        self._lock = threading.Lock()

    def _recent(self, key: str) -> deque:
        hits = self._hits.setdefault(key, deque(maxlen=self.history))
        cutoff = _now() - self.window_seconds
        while hits and hits[0] <= cutoff:
            hits.popleft()
        if not hits:
            del self._hits[key]
        return hits

    def is_blocked(self, key: str) -> bool:
        with self._lock:
            return len(self._recent(key)) >= self.max_attempts

    def retry_after(self, key: str) -> int:
        """Whole seconds until the oldest counted hit leaves the window (0 when not blocked)."""
        with self._lock:
            hits = self._recent(key)
            if len(hits) < self.max_attempts:
                return 0
            return max(1, math.ceil(hits[0] + self.window_seconds - _now()))

    def hit(self, key: str) -> None:
        with self._lock:
            self._calls += 1
            if self._calls % self.SWEEP_EVERY == 0:
                for stale in list(self._hits):
                    self._recent(stale)
            hits = self._recent(key)
            self._hits.pop(key, None)
            self._hits[key] = hits  # most recently hit keys sit last, so the oldest are evicted first
            hits.append(_now())
            while len(self._hits) > self.max_keys:
                del self._hits[next(iter(self._hits))]

    def reset(self, key: str) -> None:
        with self._lock:
            self._hits.pop(key, None)

    def clear(self) -> None:
        with self._lock:
            self._hits.clear()


class LoginLimiter(RateLimiter):
    """Failed logins. The first FREE_FAILURES are free; after that each further failure inside the window makes
    the key wait 1, 2, 4... up to MAX_DELAY seconds, counted from the latest failure. Nobody is locked out for long."""

    FREE_FAILURES = 5
    MAX_DELAY = 60

    def __init__(self):
        super().__init__(max_attempts=self.FREE_FAILURES, window_seconds=15 * 60, history=self.FREE_FAILURES + 10)

    def retry_after(self, key: str) -> int:
        with self._lock:
            hits = self._recent(key)
            if len(hits) < self.FREE_FAILURES:
                return 0
            delay = min(2 ** (len(hits) - self.FREE_FAILURES), self.MAX_DELAY)
            return max(0, math.ceil(hits[-1] + delay - _now()))

    def is_blocked(self, key: str) -> bool:
        return self.retry_after(key) > 0


# Failed logins are counted per account (by user id; unknown names share a hashed key) and per client IP.
login_limiter = LoginLimiter()
login_ip_limiter = RateLimiter(max_attempts=30, window_seconds=15 * 60)
password_reset_limiter = RateLimiter(max_attempts=3, window_seconds=60 * 60)
# New families are rare; cap sign-ups for the whole app so the public form cannot be used to flood the database.
signup_limiter = RateLimiter(max_attempts=10, window_seconds=60 * 60)
join_limiter = RateLimiter(max_attempts=10, window_seconds=60 * 60)
verification_limiter = RateLimiter(max_attempts=5, window_seconds=60 * 60)
# Mail that goes to an address nobody has confirmed yet: per family and per recipient, across the whole app.
family_mail_limiter = RateLimiter(max_attempts=10, window_seconds=60 * 60)
recipient_mail_limiter = RateLimiter(max_attempts=3, window_seconds=60 * 60)
# A wrong password on the family reset counts like a failed login.
reset_password_limiter = RateLimiter(max_attempts=5, window_seconds=15 * 60)
photo_limiter = RateLimiter(max_attempts=10, window_seconds=60 * 60)
reply_limiter = RateLimiter(max_attempts=20, window_seconds=60 * 60)
