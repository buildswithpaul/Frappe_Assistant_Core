# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""Proxies for the AR connector catalog: what can be connected, and starting a sign-in.

Degrades rather than errors against an older AR or SDK: a missing SDK method or a
404 from AR reads as ``supported: False`` so the UI can hide the catalog.
"""

import frappe

from frappe_assistant_core.chat.api.auth import _ar_user_id
from frappe_assistant_core.chat.api.connection_capabilities import _call_or_none
from frappe_assistant_core.chat.api.connections import _assert_chat_access, _client


@frappe.whitelist(methods=["GET"])
def list_connectors() -> dict:
    _assert_chat_access()
    user_id = _ar_user_id(frappe.session.user)
    client = _client()
    payload = _call_or_none(lambda: client.list_connectors(user_id=user_id))
    if payload is None:
        return {"supported": False, "connectors": []}
    return {"supported": True, "connectors": payload.get("connectors") or []}


@frappe.whitelist(methods=["POST"])
def begin_connector_connect(connector: str, app_keys: list | str, api_key: str | None = None) -> dict:
    """Start one sign-in for the chosen apps of a catalog connector.

    ``app_keys`` is a list, or a JSON string when it arrives through the SPA's form
    encoding. AR's response is returned unchanged: ``authorize_url`` is None for a
    ``user_key`` connector, whose session is already authorized.
    """
    _assert_chat_access()
    if isinstance(app_keys, str):
        app_keys = frappe.parse_json(app_keys)
    user_id = _ar_user_id(frappe.session.user)
    return _client().begin_connector_connect(
        user_id=user_id,
        connector=connector,
        app_keys=app_keys,
        api_key=(api_key or "").strip() or None,
    )
