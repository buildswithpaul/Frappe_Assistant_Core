# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
#
# This program is free software: you can redistribute it and/or modify
# it under the terms of the GNU Affero General Public License as published by
# the Free Software Foundation, either version 3 of the License, or
# (at your option) any later version.
#
# This program is distributed in the hope that it will be useful,
# but WITHOUT ANY WARRANTY; without even the implied warranty of
# MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
# GNU Affero General Public License for more details.
#
# You should have received a copy of the GNU Affero General Public License
# along with this program.  If not, see <https://www.gnu.org/licenses/>.

"""Per-day use counting for the marketplace usage report.

Counting never fails or blocks the request it sits in: every error is logged and swallowed. A use
is one Redis increment, so it survives a GET request's rollback and holds no row lock; the
buffered counts reach FAC Usage Count every five minutes and before each heartbeat.
"""

import hashlib
import json

import frappe
import redis
from frappe.utils import add_days, now_datetime, nowdate

DOCTYPE = "FAC Usage Count"
LOGGER_NAME = "frappe_assistant_core.usage"
RETENTION_DAYS = 30
# Listed in hooks.persistent_cache_keys, so bench clear-cache keeps unflushed counts.
BUFFER_KEY_PREFIX = "fac_usage_counts:"
_FLUSH_SAVEPOINT = "fac_usage_flush"

KINDS = ("page_open", "skill_read", "prompt_use", "turn")
SURFACES = ("mobile_app", "phone_browser", "desktop_browser", "widget", "raven", "api")

_PHONE_UA_MARKERS = ("Mobi", "Android")


def surface_of(client_type: str | None, user_agent: str | None) -> str:
    """Which surface a chat request came from, given the client type it declared."""
    if client_type == "mobile":
        return "mobile_app"
    if client_type in ("widget", "raven"):
        return client_type
    if client_type == "spa":
        if user_agent and any(marker in user_agent for marker in _PHONE_UA_MARKERS):
            return "phone_browser"
        return "desktop_browser"
    return "api"


def record_use(kind: str, item_doctype: str | None, item_name: str, user: str | None = None) -> None:
    """Add one to today's count for this user and item. Guest is never counted."""
    try:
        user = user or frappe.session.user
        if user == "Guest":
            return
        if kind not in KINDS or (kind == "turn" and item_name not in SURFACES):
            frappe.logger(LOGGER_NAME).warning("not counting unknown use %s of %s", kind, item_name)
            return
        field = json.dumps([kind, item_doctype or "", item_name, user])
        frappe.cache.hincrby(_buffer_key(nowdate()), field, 1)
    except Exception:
        frappe.logger(LOGGER_NAME).exception("could not count %s use of %s", kind, item_name)


def record_turn(client_type: str | None) -> None:
    """Count one chat turn under the surface it came from.

    Raven calls start_turn outside any request, with no User-Agent.
    """
    try:
        request = getattr(frappe.local, "request", None)
        surface = surface_of(client_type, frappe.get_request_header("User-Agent") if request else None)
    except Exception:
        frappe.logger(LOGGER_NAME).exception("could not tell the surface of a %s turn", client_type)
        return
    record_use("turn", None, surface)


def flush_usage_counts() -> None:
    """Add the buffered counts to FAC Usage Count. The caller commits.

    A day's buffer is renamed before it is read, so a use counted meanwhile starts a new buffer
    instead of being lost. A day whose rows cannot be written goes back into the buffer.
    """
    for day in _buffered_days():
        try:
            counts = _take_buffer(day)
        except redis.exceptions.RedisError:
            frappe.logger(LOGGER_NAME).exception("could not read the usage counts of %s", day)
            continue
        if not counts:
            continue
        frappe.db.savepoint(_FLUSH_SAVEPOINT)
        try:
            for field, count in counts.items():
                _write_count(day, *json.loads(field), int(count))
        except Exception:
            _return_to_buffer(day, counts)
            frappe.db.rollback(save_point=_FLUSH_SAVEPOINT)
            frappe.logger(LOGGER_NAME).exception("could not store the usage counts of %s", day)
        else:
            frappe.db.release_savepoint(_FLUSH_SAVEPOINT)


def scheduled_flush_usage_counts() -> None:
    """Every five minutes: store the buffered counts."""
    flush_usage_counts()
    # The counts have already left Redis: a job commits its own work.
    frappe.db.commit()  # nosemgrep


def _buffer_key(day: str) -> bytes:
    return frappe.cache.make_key(f"{BUFFER_KEY_PREFIX}{day}")


def _buffered_days() -> list[str]:
    """Every day a buffer may still hold counts for: older ones would be purged on arrival."""
    today = nowdate()
    return [add_days(today, -offset) for offset in range(RETENTION_DAYS + 1)]


def _take_buffer(day: str) -> dict:
    """Remove a day's buffer from Redis and return its {field: count}."""
    taken = frappe.cache.make_key(f"{BUFFER_KEY_PREFIX}{day}:flushing:{frappe.generate_hash()}")
    try:
        frappe.cache.rename(_buffer_key(day), taken)
    except redis.exceptions.ResponseError:
        # nothing buffered for this day
        return {}
    pipe = frappe.cache.pipeline()
    pipe.hgetall(taken)
    pipe.delete(taken)
    counts, _deleted = pipe.execute()
    return {field.decode(): count for field, count in counts.items()}


def _return_to_buffer(day: str, counts: dict) -> None:
    try:
        pipe = frappe.cache.pipeline()
        for field, count in counts.items():
            pipe.hincrby(_buffer_key(day), field, int(count))
        pipe.execute()
    except redis.exceptions.RedisError:
        frappe.logger(LOGGER_NAME).exception("lost the usage counts of %s", day)


def _write_count(day: str, kind: str, item_doctype: str, item_name: str, user: str, count: int) -> None:
    key = "|".join((day, kind, item_doctype, item_name, user))
    table = frappe.qb.DocType(DOCTYPE)
    now = now_datetime()
    (
        frappe.qb.into(table)
        .columns(
            table.name,
            table.creation,
            table.modified,
            table.owner,
            table.modified_by,
            table.day,
            table.kind,
            table.item_doctype,
            table.item_name,
            table.user,
            table.count,
        )
        .insert(
            hashlib.sha1(key.encode()).hexdigest()[:20],
            now,
            now,
            user,
            user,
            day,
            kind,
            item_doctype,
            item_name,
            user,
            count,
        )
        .on_duplicate_key_update(table.count, table.count + count)
        .on_duplicate_key_update(table.modified, now)
        .run()
    )


def purge_old_usage_counts() -> None:
    """Daily job: drop rows older than the retention window."""
    table = frappe.qb.DocType(DOCTYPE)
    frappe.qb.from_(table).delete().where(table.day < add_days(nowdate(), -RETENTION_DAYS)).run()
