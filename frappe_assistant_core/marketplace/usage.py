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

Counting never fails or blocks the request it sits in: every error is logged and swallowed.
"""

import hashlib

import frappe
from frappe.utils import add_days, now_datetime, nowdate

DOCTYPE = "FAC Usage Count"
LOGGER_NAME = "frappe_assistant_core.usage"
RETENTION_DAYS = 30

KINDS = ("page_open", "skill_read", "prompt_use", "turn")
SURFACES = ("mobile_app", "phone_browser", "desktop_browser", "widget", "raven", "api")

_PHONE_UA_MARKERS = ("Mobi", "Android")


def surface_of(client_type: str, user_agent: str | None) -> str:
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
        _write_count(kind, item_doctype or "", item_name, user)
    except Exception:
        frappe.logger(LOGGER_NAME).exception("could not count %s use of %s", kind, item_name)


def _write_count(kind: str, item_doctype: str, item_name: str, user: str) -> None:
    day = nowdate()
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
            1,
        )
        .on_duplicate_key_update(table.count, table.count + 1)
        .on_duplicate_key_update(table.modified, now)
        .run()
    )


def purge_old_usage_counts() -> None:
    """Daily job: drop rows older than the retention window."""
    table = frappe.qb.DocType(DOCTYPE)
    frappe.qb.from_(table).delete().where(table.day < add_days(nowdate(), -RETENTION_DAYS)).run()
