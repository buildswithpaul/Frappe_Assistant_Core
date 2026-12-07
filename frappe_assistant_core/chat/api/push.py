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

"""Endpoints the FAC Chat SPA uses to turn push notifications on for a device.

Each acts for the signed-in user only. See ``chat.push_alerts`` for what is sent and when.
"""

from importlib.util import find_spec

import frappe
from frappe import _

from frappe_assistant_core.chat import push_alerts, push_relay
from frappe_assistant_core.chat.api.settings.access import has_seat
from frappe_assistant_core.chat.doctype.fac_chat_user_preferences.fac_chat_user_preferences import (
    FACChatUserPreferences,
)
from frappe_assistant_core.chat.gate import is_chat_enabled

MAX_CLIENT_ID_LENGTH = 64


def _require_chat_user() -> str:
    user = frappe.session.user
    if user == "Guest" or not is_chat_enabled():
        frappe.throw(_("FAC Chat is not available."), frappe.PermissionError)
    return user


def _push_available() -> bool:
    """Whether this site can send pushes: the pywebpush dependency is installed."""
    return find_spec("pywebpush") is not None


def _topics(user: str) -> dict:
    prefs = FACChatUserPreferences.get_or_create_preferences(user)
    return {
        "billing": bool(prefs.push_billing),
        "news": bool(prefs.push_news),
        "show_billing": push_relay.is_cloud_admin(user),
    }


@frappe.whitelist(methods=["GET"])
def get_push_status() -> dict:
    """Whether the site can send pushes, how many of the user's devices receive them, whether
    FAC Cloud is connected, and the user's switches for what FAC Cloud sends."""
    user = _require_chat_user()
    return {
        "available": _push_available(),
        "devices": frappe.db.count(push_alerts.SUBSCRIPTION_DOCTYPE, {"user": user}),
        "cloud": frappe.db.get_single_value("FAC Chat Settings", "registration_status") == "Registered",
        **_topics(user),
    }


@frappe.whitelist(methods=["POST"])
def update_push_topics(billing: bool | None = None, news: bool | None = None) -> dict:
    """Switch the user's billing alerts and news and offers; only the ones passed change."""
    user = _require_chat_user()
    prefs = FACChatUserPreferences.get_or_create_preferences(user)
    changes = {"push_billing": billing, "push_news": news}
    for field, value in changes.items():
        if value is not None:
            prefs.set(field, int(frappe.utils.sbool(value)))
    prefs.save(ignore_permissions=True)
    return _topics(user)


@frappe.whitelist(methods=["POST"])
def get_push_key() -> dict:
    """The VAPID public key a browser subscribes with. POST: the first call creates the
    site's keys, and Frappe rolls back a GET request's writes."""
    _require_chat_user()
    if not _push_available():
        frappe.throw(_("Push notifications are not set up on this site."))
    return {"public_key": push_alerts.public_key()}


@frappe.whitelist(methods=["POST"])
def subscribe(subscription: dict, device_label: str | None = None) -> dict:
    """Start sending this device the user's notifications."""
    user = _require_chat_user()
    if has_seat(user) is False:
        frappe.throw(_("You need FAC Chat access to receive notifications."), frappe.PermissionError)
    push_alerts.save_subscription(user, subscription, device_label or "")
    return {"devices": frappe.db.count(push_alerts.SUBSCRIPTION_DOCTYPE, {"user": user})}


@frappe.whitelist(methods=["POST"])
def unsubscribe(endpoint: str) -> dict:
    """Stop sending this device notifications."""
    user = frappe.session.user
    if user != "Guest":
        push_alerts.remove_subscription(user, endpoint)
    return {"devices": frappe.db.count(push_alerts.SUBSCRIPTION_DOCTYPE, {"user": user})}


@frappe.whitelist(methods=["POST"])
def set_presence(client_id: str, visible: bool = False) -> None:
    """A FAC Chat screen reports whether it is on view, so nothing is pushed while it is."""
    user = _require_chat_user()
    if not client_id or len(client_id) > MAX_CLIENT_ID_LENGTH:
        frappe.throw(_("Invalid client id."), frappe.ValidationError)
    push_alerts.mark_on_screen(user, client_id, frappe.utils.sbool(visible))
