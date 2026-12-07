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

"""Hands FAC Cloud's notifications to this site's users.

Every few minutes the site asks FAC Cloud for what it has queued for phones and sends each
notification itself, with its own VAPID key, to its own users' devices. What FAC Cloud learns
in return is counts: devices and switch states per user, and how each notification went.
Endpoints and keys never leave the site.
"""

import json
from collections import Counter

import frappe
from frappe.utils import nowdate

from frappe_assistant_core.chat import push_alerts
from frappe_assistant_core.chat.gate import is_chat_enabled

ADMINS_CACHE_KEY = "fac_push_admins"
RESULTS_KEY = "fac_push_results"
REPORTED_USERS_KEY = "fac_push_reported_users"
CAP_KEY = "fac_push_capped:{user}:{day}"

POLL_TIMEOUT_SECONDS = 15
CAP_SECONDS = 2 * 24 * 3600
PREFERENCES_DOCTYPE = "FAC Chat User Preferences"
DEFAULT_SWITCHES = {"push_billing": 1, "push_news": 0}
CAPPED_CATEGORIES = (push_alerts.NEWS, push_alerts.OFFERS)


def is_cloud_admin(user: str | None = None) -> bool:
    """Whether FAC Cloud last named the user an admin of this tenant (Owner or Admin)."""
    return (user or frappe.session.user) in (frappe.cache.get_value(ADMINS_CACHE_KEY) or [])


# --- Poll ----------------------------------------------------------------------------


def poll_pending_push() -> None:
    """Scheduler job: report to FAC Cloud, collect what it has queued, queue each to send."""
    try:
        if _can_poll():
            _poll()
    except Exception:
        frappe.log_error(title="FAC Cloud push poll failed", message=frappe.get_traceback())


def _can_poll() -> bool:
    return bool(
        is_chat_enabled()
        and frappe.db.get_single_value("FAC Chat Settings", "registration_status") == "Registered"
        and frappe.get_all(push_alerts.SUBSCRIPTION_DOCTYPE, limit=1, pluck="name")
    )


def _poll() -> None:
    from frappe_assistant_core.chat.fac_cloud_client import get_fac_cloud_client

    client = get_fac_cloud_client(POLL_TIMEOUT_SECONDS)
    if not client:
        return
    snapshot = _users_snapshot()
    sent_results = frappe.cache.lrange(RESULTS_KEY, 0, -1)
    report = {}
    if _devices_of(snapshot) != _devices_of(frappe.cache.get_value(REPORTED_USERS_KEY) or {}):
        report["users"] = snapshot
    deliveries = _decode(sent_results)
    if deliveries:
        report["deliveries"] = deliveries

    reply = client.pending_push(report=report or None, timeout=POLL_TIMEOUT_SECONDS)

    # Only what was read goes: a send job may have appended since, and that is for the next poll.
    frappe.cache.ltrim(RESULTS_KEY, len(sent_results), -1)
    if "users" in report:
        frappe.cache.set_value(REPORTED_USERS_KEY, snapshot)
    _handle_reply(reply or {})


def _handle_reply(reply: dict) -> None:
    admins = reply.get("admins")
    if isinstance(admins, list):
        frappe.cache.set_value(ADMINS_CACHE_KEY, admins)
    for notification in reply.get("notifications") or []:
        if isinstance(notification, dict) and notification.get("id"):
            frappe.enqueue(
                "frappe_assistant_core.chat.push_relay.send_cloud_notification",
                queue="short",
                job_id=f"fac_cloud_push:{notification['id']}",
                deduplicate=True,
                item=notification,
            )


def _decode(raw_results: list) -> list[dict]:
    results = []
    for raw in raw_results:
        try:
            results.append(json.loads(raw))
        except ValueError:
            continue
    return results


def _devices_of(snapshot: dict) -> dict:
    """A snapshot without the users who have no device: they are reported once, then forgotten."""
    return {user: entry for user, entry in snapshot.items() if entry.get("devices")}


def _users_snapshot() -> dict:
    """Devices and switch states for every user with a device, and for each user last reported
    with one (now reported with none, since FAC Cloud only updates the users named)."""
    counts = Counter(frappe.get_all(push_alerts.SUBSCRIPTION_DOCTYPE, pluck="user"))
    previous = _devices_of(frappe.cache.get_value(REPORTED_USERS_KEY) or {})
    users = set(counts) | set(previous)
    switches = _switches(users)
    return {
        user: {
            "devices": counts.get(user, 0),
            "billing": bool(switches[user]["push_billing"]),
            "news": bool(switches[user]["push_news"]),
        }
        for user in users
    }


def _switches(users) -> dict[str, dict]:
    rows = frappe.get_all(
        PREFERENCES_DOCTYPE,
        filters={"user": ["in", list(users)]},
        fields=["user", "push_billing", "push_news"],
    )
    found = {row.user: row for row in rows}
    return {user: found.get(user) or DEFAULT_SWITCHES for user in users}


# --- Send ----------------------------------------------------------------------------


def send_cloud_notification(item: dict) -> None:
    """Background job: send one FAC Cloud notification to the users it names, and note how it went."""
    category = item["category"]
    switch = "push_billing" if category == push_alerts.BILLING else "push_news"
    targets = [
        user for user in item.get("user_ids") or [] if _has_device(user) and push_alerts.may_receive(user)
    ]
    switches = _switches(targets)
    result = {"notification": item["id"], "targeted": len(targets), "sent": 0, "failed": 0}
    result.update(skipped_switch=0, skipped_cap=0)

    payload = json.dumps(push_alerts.cloud_payload(item))
    headers = {"Urgency": "normal", "Topic": push_alerts._topic(f"fac-cloud:{item['id']}")}
    for user in targets:
        if not switches[user][switch]:
            result["skipped_switch"] += 1
        elif category in CAPPED_CATEGORIES and not _claim_today(user):
            result["skipped_cap"] += 1
        else:
            sent, failed = push_alerts.send_to_user(user, payload, push_alerts.TTL_SECONDS[category], headers)
            result["sent"] += sent
            result["failed"] += failed
    frappe.cache.rpush(RESULTS_KEY, json.dumps(result))


def _has_device(user: str) -> bool:
    return bool(frappe.db.exists(push_alerts.SUBSCRIPTION_DOCTYPE, {"user": user}))


def _claim_today(user: str) -> bool:
    """True for the first news or offer to reach the user on the site's date."""
    key = frappe.cache.make_key(CAP_KEY.format(user=user, day=nowdate()))
    # Raw set: set-if-absent has to be atomic, which set_value cannot express. make_key keeps it per site.
    return bool(frappe.cache.set(key, 1, nx=True, ex=CAP_SECONDS))  # nosemgrep
