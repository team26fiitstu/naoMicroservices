"""
idempotency.py — Idempotency-Key deduplication for POST /exercise/create

A client that may repeat a create request (e.g. after a read timeout, when the
first request may already have been processed) sends the same Idempotency-Key
header with every attempt. The first request creates the exercise and records
the key; a repeated request gets the already created exercise back.

Records live inside EXERCISES_DIR, one file per key:

  /service/exercises/
  └── _idempotency/              ← no config.json, so list_exercises() ignores it
      ├── .lock                  ← serializes check-and-create across workers
      └── <sha256(key)>.json     ← {"exercise_id": "...", "request_sha256": "..."}

A record whose exercise was deleted is ignored, so the key creates a new one.
The same key with a different request body is a client error (409 Conflict).
"""

import hashlib
import json
import os
import threading
from contextlib import contextmanager
from datetime import datetime, timezone

try:
    import fcntl
except ImportError:  # Windows dev machines: in-process lock only
    fcntl = None

from app import storage

IDEMPOTENCY_DIRNAME = "_idempotency"
MAX_KEY_LENGTH = 255
_thread_lock = threading.Lock()


class IdempotencyKeyReused(Exception):
    """The key was already used for a request with a different body."""


def _dir() -> str:
    return os.path.join(storage.EXERCISES_DIR, IDEMPOTENCY_DIRNAME)


def _record_path(key: str) -> str:
    return os.path.join(_dir(), hashlib.sha256(key.encode("utf-8")).hexdigest() + ".json")


def valid_key(key: str) -> bool:
    return 0 < len(key) <= MAX_KEY_LENGTH and key.isprintable() and key.strip() == key


def request_fingerprint(**fields) -> str:
    """Stable hash of a create request; bytes values are hashed separately."""
    normalized = {
        name: hashlib.sha256(value).hexdigest() if isinstance(value, bytes) else value
        for name, value in fields.items()
    }
    return hashlib.sha256(json.dumps(normalized, sort_keys=True).encode("utf-8")).hexdigest()


@contextmanager
def locked():
    """Exclusive lock across threads and gunicorn worker processes."""
    os.makedirs(_dir(), exist_ok=True)
    with _thread_lock, open(os.path.join(_dir(), ".lock"), "a") as lock_file:
        if fcntl is not None:
            fcntl.flock(lock_file, fcntl.LOCK_EX)
        try:
            yield
        finally:
            if fcntl is not None:
                fcntl.flock(lock_file, fcntl.LOCK_UN)


def find_exercise(key: str, fingerprint: str):
    """Exercise ID created earlier with this key, or None. Call while locked()."""
    try:
        with open(_record_path(key), "r") as f:
            record = json.load(f)
    except (FileNotFoundError, json.JSONDecodeError):
        return None
    exercise_id = record.get("exercise_id") if isinstance(record, dict) else None
    if not isinstance(exercise_id, str) or not storage.exercise_exists(exercise_id):
        return None
    if record.get("request_sha256") != fingerprint:
        raise IdempotencyKeyReused(key)
    return exercise_id


def remember(key: str, fingerprint: str, exercise_id: str) -> None:
    """Record the exercise created with this key. Call while locked()."""
    path = _record_path(key)
    tmp_path = path + ".tmp"
    with open(tmp_path, "w") as f:
        json.dump({
            "exercise_id": exercise_id,
            "request_sha256": fingerprint,
            "created_at": datetime.now(timezone.utc).isoformat(),
        }, f)
    os.replace(tmp_path, path)
