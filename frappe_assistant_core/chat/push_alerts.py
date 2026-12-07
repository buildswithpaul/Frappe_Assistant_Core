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

"""Push notifications for FAC Chat: tell a user who is away that FACO needs them.

Two moments send one, and only while none of the user's FAC Chat screens is on view:
a turn that paused for an approval, and a turn that failed. The relay reports every event
through ``helpers._emit_socket_event``, which calls :func:`on_relay_event`; delivery runs
in a background job so the relay never waits on a push service.

Lock screens show the conversation's title only, never the reply.
"""

import base64
import hashlib
import json
import time
from urllib.parse import urlsplit

import frappe
from frappe import _
from frappe.translate import get_user_lang
from frappe.utils import get_url, now_datetime

from frappe_assistant_core.chat.api.settings.access import has_seat

SUBSCRIPTION_DOCTYPE = "FAC Push Subscription"
SETTINGS_DOCTYPE = "FAC Chat Settings"

APPROVAL = "approval"
FAILED = "failed"
# What FAC Cloud sends, by the category it names.
BILLING = "billing"
NEWS = "news"
OFFERS = "offers"

# How long a push service keeps an undelivered message. An approval stays useful until
# answered; a failure is stale news after an hour; a billing warning is good for a day and
# news or an offer for three.
TTL_SECONDS = {APPROVAL: 24 * 3600, FAILED: 3600, BILLING: 24 * 3600, NEWS: 72 * 3600, OFFERS: 72 * 3600}

# A screen that stops reporting (the app was killed while on view) counts as gone after this.
ON_SCREEN_SECONDS = 90
MAX_DEVICES_PER_USER = 10

# The server POSTs to whatever endpoint a browser hands over, so only the browsers' own
# push services are accepted: anything else would let a user aim the server at an
# internal address.
PUSH_SERVICE_HOSTS = (
    "fcm.googleapis.com",
    # Google's older push host, still handed out by Chromium builds without Google API keys.
    "jmt17.google.com",
    "updates.push.services.mozilla.com",
    ".push.services.mozilla.com",
    ".push.apple.com",
    ".notify.windows.com",
)


# --- Event decision ------------------------------------------------------------------


def alert_kind(data: dict) -> str | None:
    """Which notification, if any, a relay event calls for."""
    event = data.get("event")
    if event == "stream_complete" and data.get("interrupted"):
        return APPROVAL
    if event == "stream_error":
        return FAILED
    return None


def on_relay_event(session_id: str, data: dict) -> None:
    """Called for every relay event. Cheap for the ones that do not notify; never raises."""
    kind = alert_kind(data)
    if not kind or not session_id:
        return
    try:
        conversation = frappe.db.get_value(
            "FAC Chat Conversation", session_id, ["user", "title"], as_dict=True
        )
        if not conversation or not conversation.user:
            return
        user = conversation.user
        if not frappe.db.exists(SUBSCRIPTION_DOCTYPE, {"user": user}) or is_on_screen(user):
            return
        frappe.enqueue(
            "frappe_assistant_core.chat.push_alerts.deliver",
            queue="short",
            job_id=f"fac_push:{session_id}:{kind}:{data.get('message_id') or ''}",
            deduplicate=True,
            user=user,
            kind=kind,
            session_id=session_id,
            chat_title=conversation.title or "",
        )
    except Exception:
        frappe.log_error(title="FAC push notification not queued", message=frappe.get_traceback())


# --- Presence ------------------------------------------------------------------------


def _presence_key(user: str) -> str:
    return f"fac_push_on_screen:{user}"


def mark_on_screen(user: str, client_id: str, visible: bool) -> None:
    """Record whether one FAC Chat screen (a tab or the installed app) is on view."""
    if visible:
        frappe.cache.hset(_presence_key(user), client_id, time.time() + ON_SCREEN_SECONDS)
    else:
        frappe.cache.hdel(_presence_key(user), client_id)


def is_on_screen(user: str) -> bool:
    """Whether any of the user's FAC Chat screens reported being on view recently."""
    now = time.time()
    screens = frappe.cache.hgetall(_presence_key(user)) or {}
    return any(_as_float(until) > now for until in screens.values())


def _as_float(value) -> float:
    try:
        return float(value)
    except (TypeError, ValueError):
        return 0.0


# --- Subscriptions -------------------------------------------------------------------


def is_push_service(endpoint: str) -> bool:
    """Whether an endpoint is an https URL on a browser vendor's push service."""
    try:
        parts = urlsplit(endpoint)
    except ValueError:
        return False
    host = (parts.hostname or "").lower()
    if parts.scheme != "https" or not host or parts.username or parts.password:
        return False
    return any(host == h or (h.startswith(".") and host.endswith(h)) for h in PUSH_SERVICE_HOSTS)


def _is_b64url(value, min_len: int, max_len: int) -> bool:
    if not isinstance(value, str) or not min_len <= len(value) <= max_len:
        return False
    allowed = set("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_=")
    return set(value) <= allowed


def endpoint_hash(endpoint: str) -> str:
    return hashlib.sha256(endpoint.encode()).hexdigest()


def save_subscription(user: str, subscription: dict, device_label: str = "") -> None:
    """Store a device's subscription for ``user``. A device that subscribed for someone
    else (a shared phone after another sign-in) moves to ``user``."""
    endpoint = (subscription or {}).get("endpoint")
    keys = (subscription or {}).get("keys") or {}
    if not isinstance(endpoint, str) or len(endpoint) > 2000 or not is_push_service(endpoint):
        frappe.throw(_("This browser's push service is not supported."), frappe.ValidationError)
    if not _is_b64url(keys.get("p256dh"), 80, 100) or not _is_b64url(keys.get("auth"), 16, 32):
        frappe.throw(_("The browser sent an incomplete push subscription."), frappe.ValidationError)

    digest = endpoint_hash(endpoint)
    values = {
        "user": user,
        "device_label": (device_label or "")[:140],
        "endpoint": endpoint,
        "p256dh": keys["p256dh"],
        "auth": keys["auth"],
    }
    if not _update_device(digest, values):
        # A savepoint, because Postgres aborts the whole transaction on a duplicate key.
        frappe.db.savepoint("fac_push_device")
        try:
            frappe.get_doc({"doctype": SUBSCRIPTION_DOCTYPE, "endpoint_hash": digest, **values}).insert(
                ignore_permissions=True
            )
        except (frappe.UniqueValidationError, frappe.DuplicateEntryError):
            # Another request stored the same device first (the app re-registers it on
            # opening while the user taps the switch): update that row instead.
            frappe.db.rollback(save_point="fac_push_device")
            frappe.clear_last_message()
            _update_device(digest, values)
    _trim_devices(user)


def _update_device(digest: str, values: dict) -> bool:
    name = frappe.db.get_value(SUBSCRIPTION_DOCTYPE, {"endpoint_hash": digest})
    if not name:
        return False
    doc = frappe.get_doc(SUBSCRIPTION_DOCTYPE, name)
    doc.update(values)
    doc.save(ignore_permissions=True)
    return True


def _trim_devices(user: str) -> None:
    extra = frappe.get_all(
        SUBSCRIPTION_DOCTYPE,
        filters={"user": user},
        order_by="modified desc",
        pluck="name",
        start=MAX_DEVICES_PER_USER,
        page_length=100,
    )
    for name in extra:
        frappe.delete_doc(SUBSCRIPTION_DOCTYPE, name, ignore_permissions=True, force=True)


def remove_subscription(user: str, endpoint: str) -> None:
    """Forget a device, if it belongs to ``user``."""
    name = frappe.db.get_value(
        SUBSCRIPTION_DOCTYPE, {"endpoint_hash": endpoint_hash(endpoint or ""), "user": user}
    )
    if name:
        frappe.delete_doc(SUBSCRIPTION_DOCTYPE, name, ignore_permissions=True, force=True)


# --- Keys ----------------------------------------------------------------------------


def public_key() -> str:
    """This site's VAPID public key, the applicationServerKey browsers subscribe with."""
    return _keys()[0]


def _keys() -> tuple[str, str]:
    """(public key, private PEM), generated once per site under a lock."""
    from frappe.utils.password import get_decrypted_password
    from frappe.utils.synchronization import filelock

    public = frappe.db.get_single_value(SETTINGS_DOCTYPE, "push_vapid_public_key")
    if not public:
        with filelock("fac_push_vapid_keys"):
            public = frappe.db.get_single_value(SETTINGS_DOCTYPE, "push_vapid_public_key")
            if not public:
                return _generate_keys()
    private = get_decrypted_password(SETTINGS_DOCTYPE, SETTINGS_DOCTYPE, "push_vapid_private_key")
    return public, private


def _generate_keys() -> tuple[str, str]:
    from cryptography.hazmat.primitives import serialization
    from py_vapid import Vapid

    vapid = Vapid()
    vapid.generate_keys()
    private = vapid.private_pem().decode()
    point = vapid.public_key.public_bytes(
        serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint
    )
    public = base64.urlsafe_b64encode(point).decode().rstrip("=")

    from frappe.utils.password import set_encrypted_password

    # Field by field rather than settings.save(), whose hooks belong to the chat settings
    # form. The private key goes through the encrypted password store, never db.set_value.
    set_encrypted_password(SETTINGS_DOCTYPE, SETTINGS_DOCTYPE, private, "push_vapid_private_key")
    frappe.db.set_single_value(SETTINGS_DOCTYPE, "push_vapid_public_key", public)
    return public, private


# --- Delivery ------------------------------------------------------------------------


def notification_payload(kind: str, session_id: str, chat_title: str) -> dict:
    """What the service worker shows. The conversation's title only: never the reply."""
    if kind == APPROVAL:
        title = _("FACO needs your approval")
        fallback = _("Open the chat to review the action.")
    else:
        title = _("A reply didn't finish")
        fallback = _("Open the chat to see what happened.")
    return {
        "kind": kind,
        "title": title,
        "body": chat_title.strip() or fallback,
        "tag": f"fac-chat:{session_id}",
        "url": f"/copilot/chat/{session_id}",
    }


def cloud_payload(item: dict) -> dict:
    """What the service worker shows for a FAC Cloud notification. The text is FAC Cloud's own."""
    route = item.get("route")
    return {
        "kind": item["category"],
        "title": item.get("title") or "",
        "body": item.get("body") or "",
        "tag": f"fac-cloud:{item['id']}",
        "url": f"/copilot{route}" if route else "/copilot",
    }


def _vapid_subject() -> str:
    url = get_url()
    if url.startswith("https://"):
        return url
    return f"mailto:noreply@{urlsplit(url).hostname or 'localhost'}"


def _topic(session_id: str) -> str:
    """Push services replace a waiting message with the same topic (at most 32 url-safe chars)."""
    digest = hashlib.sha256(session_id.encode()).digest()
    return base64.urlsafe_b64encode(digest).decode().rstrip("=")[:32]


def may_receive(user: str) -> bool:
    """Whether the user may still be told about their chats. Devices are forgotten only on
    sign-out in the app, so a user disabled or unseated since must not keep receiving."""
    if not frappe.db.get_value("User", user, "enabled"):
        return False
    return has_seat(user) is not False


def send_to_user(user: str, payload: str, ttl: int, headers: dict) -> tuple[int, int]:
    """Send ``payload`` to every device the user subscribed and return (sent, failed).
    A device its push service reports gone is forgotten."""
    from pywebpush import WebPushException, webpush

    devices = frappe.get_all(
        SUBSCRIPTION_DOCTYPE, filters={"user": user}, fields=["name", "endpoint", "p256dh", "auth"]
    )
    if not devices:
        return 0, 0
    _public, private = _keys()
    from py_vapid import Vapid

    vapid = Vapid.from_pem(private.encode())
    sent = failed = 0
    for device in devices:
        try:
            webpush(
                subscription_info={
                    "endpoint": device.endpoint,
                    "keys": {"p256dh": device.p256dh, "auth": device.auth},
                },
                data=payload,
                vapid_private_key=vapid,
                vapid_claims={"sub": _vapid_subject()},
                ttl=ttl,
                headers=headers,
                timeout=10,
            )
            frappe.db.set_value(SUBSCRIPTION_DOCTYPE, device.name, "last_sent", now_datetime())
            sent += 1
        except WebPushException as exc:
            failed += 1
            status = getattr(exc.response, "status_code", None)
            if status in (404, 410):
                # The browser dropped this subscription (app uninstalled, permission revoked).
                frappe.delete_doc(SUBSCRIPTION_DOCTYPE, device.name, ignore_permissions=True, force=True)
            else:
                frappe.log_error(title="FAC push notification failed", message=f"status={status}")
        except Exception:
            failed += 1
            frappe.log_error(title="FAC push notification failed", message=frappe.get_traceback())
    return sent, failed


def deliver(user: str, kind: str, session_id: str, chat_title: str = "") -> None:
    """Background job: send one notification to every device the user subscribed."""
    if not may_receive(user):
        return
    frappe.local.lang = get_user_lang(user)
    payload = json.dumps(notification_payload(kind, session_id, chat_title))
    headers = {"Urgency": "high" if kind == APPROVAL else "normal", "Topic": _topic(session_id)}
    send_to_user(user, payload, TTL_SECONDS[kind], headers)
    # No commit here: Frappe's job runner (execute_job) commits once this returns.
