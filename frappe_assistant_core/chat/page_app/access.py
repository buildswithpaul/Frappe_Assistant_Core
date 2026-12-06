# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""Who may install a FAC Page or a FAC Page Group as an app, and the key its manifest and icons are
reached by.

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
from frappe_assistant_core.assistant_core.doctype.fac_page.fac_page import SHARED, SYSTEM_MANAGER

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
    # Installed page apps hold keys made from exactly this message.
    return None if creation is None else _key(f"{name}\n{creation}")


def key_matches(name: str, key: str) -> bool:
    return _matches(page_key(name), key)


def group_pages(name: str, user: str) -> list[dict]:
    """The pages of group ``name`` that ``user`` may open, in tab order: ``[{"name", "title"}]``.

    A page made personal again keeps its name and its row, and installable() would still pass it
    for its owner, so a page counts only while it is shared and published. For such a page,
    installable() comes down to a Desk user holding System Manager or one of the page's roles,
    which is checked here for all the pages at once.
    """
    rows = frappe.get_all(
        "FAC Page Group Page",
        filters={"parent": name, "parenttype": "FAC Page Group"},
        pluck="page",
        order_by="idx asc",
    )
    if not rows or user == "Guest" or frappe.db.get_value("User", user, "user_type") != "System User":
        return []
    titles = dict(
        frappe.get_all(
            "FAC Page",
            filters={"name": ["in", rows], "visibility": SHARED, "published": 1},
            fields=["name", "title"],
            as_list=True,
        )
    )
    if not titles:
        return []
    user_roles = set(frappe.get_roles(user))
    if SYSTEM_MANAGER in user_roles:
        allowed = set(titles)
    else:
        allowed = {
            row.parent
            for row in frappe.get_all(
                "FAC Page Role",
                filters={"parenttype": "FAC Page", "parent": ["in", list(titles)]},
                fields=["parent", "role"],
            )
            if row.role in user_roles
        }
    return [{"name": page, "title": titles[page]} for page in rows if page in allowed]


def group_key(name: str) -> str | None:
    """The group's key, or None for a group that does not exist; never equal to a page's key."""
    creation = frappe.db.get_value("FAC Page Group", name, "creation")
    return None if creation is None else _key(f"group\n{name}\n{creation}")


def group_key_matches(name: str, key: str) -> bool:
    return _matches(group_key(name), key)


def _key(message: str) -> str:
    return hmac.new(get_encryption_key().encode(), message.encode(), hashlib.sha256).hexdigest()[:KEY_LENGTH]


def _matches(expected: str | None, key: str) -> bool:
    return bool(expected and key) and hmac.compare_digest(expected, key)
