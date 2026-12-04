# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""Who may install a FAC Page as an app, and the key its manifest and icons are reached by.

The manifest and icons are fetched without the session (a same-origin manifest link sends no
cookies unless asked to, and Android's app packaging fetches icons from Google's servers), so they
are served by a per-page key instead. The shell writes the key only for a viewer who may open the
page, and deleting the page and making it again changes the key.
"""

import hashlib
import hmac

import frappe
from frappe.utils.password import get_encryption_key

from frappe_assistant_core.api.fac_page import can_open_page
from frappe_assistant_core.assistant_core.doctype.fac_page.fac_page import SHARED

KEY_LENGTH = 24


def installable(name: str, user: str) -> bool:
    """Whether ``user`` may install the FAC Page ``name``: a Desk user who may open it, and never a draft."""
    if user == "Guest" or frappe.db.get_value("User", user, "user_type") != "System User":
        return False
    if not can_open_page(name, user):
        return False
    visibility, published = frappe.db.get_value("FAC Page", name, ["visibility", "published"])
    return visibility != SHARED or bool(published)


def page_key(name: str) -> str | None:
    """The page's key, or None for a page that does not exist."""
    creation = frappe.db.get_value("FAC Page", name, "creation")
    if creation is None:
        return None
    message = f"{name}\n{creation}".encode()
    return hmac.new(get_encryption_key().encode(), message, hashlib.sha256).hexdigest()[:KEY_LENGTH]


def key_matches(name: str, key: str) -> bool:
    expected = page_key(name)
    return bool(expected and key) and hmac.compare_digest(expected, key)
