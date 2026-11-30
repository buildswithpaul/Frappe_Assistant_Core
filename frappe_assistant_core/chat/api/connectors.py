# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""Proxies for the AR connector catalog: what can be connected, and starting a sign-in.

Degrades rather than errors against an older AR or SDK: a missing SDK method, or AR
answering that it has no such endpoint, reads as ``supported: False`` so the UI can
hide the catalog.
"""

from urllib.parse import urlsplit

import frappe
from frappe import _

from frappe_assistant_core.chat.api.auth import _ar_user_id
from frappe_assistant_core.chat.api.connection_capabilities import _call_or_none
from frappe_assistant_core.chat.api.connections import _assert_chat_access, _client
from frappe_assistant_core.chat.cloud_url import get_fac_cloud_url


@frappe.whitelist(methods=["GET"])
def list_connectors() -> dict:
    _assert_chat_access()
    user_id = _ar_user_id(frappe.session.user)
    client = _client()
    payload = _call_or_none(client, "list_connectors", user_id=user_id)
    if payload is None:
        return {"supported": False, "connectors": []}
    rows = payload.get("connectors") or []
    return {"supported": True, "connectors": [{**row, "icon": _icon_url(row.get("icon"))} for row in rows]}


def _icon_url(icon: str | None) -> str | None:
    """An icon the SPA can load: AR's site-relative file path made absolute on the AR
    host, an absolute https URL kept, anything else (http, javascript:, data:) None."""
    icon = (icon or "").strip() if isinstance(icon, str) else ""
    if not icon:
        return None
    parts = urlsplit(icon)
    if parts.scheme or parts.netloc:
        return icon if parts.scheme == "https" and parts.netloc else None
    return f"{get_fac_cloud_url()}/{icon.lstrip('/')}"


def _parse_app_keys(app_keys: list | str) -> list[str]:
    """The chosen app keys as a non-empty list of non-empty strings, else a ValidationError."""
    invalid = _("Choose at least one app to connect.")
    if isinstance(app_keys, str):
        try:
            app_keys = frappe.parse_json(app_keys)
        except ValueError:
            frappe.throw(invalid, frappe.ValidationError)
    if not (
        isinstance(app_keys, list)
        and app_keys
        and all(isinstance(key, str) and key.strip() for key in app_keys)
    ):
        frappe.throw(invalid, frappe.ValidationError)
    return app_keys


@frappe.whitelist(methods=["POST"])
def begin_connector_connect(connector: str, app_keys: list | str, api_key: str | None = None) -> dict:
    """Start one sign-in for the chosen apps of a catalog connector.

    ``app_keys`` is a list, or a JSON string when it arrives through the SPA's form
    encoding. AR's response is returned unchanged: ``authorize_url`` is None for a
    ``user_key`` connector, whose session is already authorized. An older AR or SDK
    without the catalog reads ``{"supported": False}``.
    """
    _assert_chat_access()
    app_keys = _parse_app_keys(app_keys)
    user_id = _ar_user_id(frappe.session.user)
    client = _client()
    key = (api_key or "").strip() or None
    payload = _call_or_none(
        client,
        "begin_connector_connect",
        user_id=user_id,
        connector=connector,
        app_keys=app_keys,
        api_key=key,
    )
    if payload is None:
        return {"supported": False}
    return payload
