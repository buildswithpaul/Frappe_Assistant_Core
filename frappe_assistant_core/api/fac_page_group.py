# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""The FAC Page Groups a viewer can open, for the Groups row on Desk's FAC Pages list."""

import frappe

from frappe_assistant_core.chat.page_app.access import group_pages
from frappe_assistant_core.chat.page_app.manifest import app_path


@frappe.whitelist(methods=["GET"])
def list_groups() -> list[dict]:
    """``[{"name", "title", "app_url"}]`` for each group holding a page the session user can open."""
    user = frappe.session.user
    # Viewers cannot read FAC Page Group; which groups they see is decided by group_pages below.
    groups = frappe.get_all("FAC Page Group", fields=["name", "title"], order_by="title asc")
    return [
        {"name": group.name, "title": group.title, "app_url": app_path(group.name, "group")}
        for group in groups
        if group_pages(group.name, user)
    ]
