# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""FAC's Desktop Icon opens FAC Chat, as the apps-screen hook now does.

Frappe writes an app's Desktop Icon from its `add_to_apps_screen` route once, at install, and
never again, so on an existing site the icon still opens the FAC Admin page. A link an admin
changed by hand is left alone.
"""

import frappe

OLD_ROUTES = ("/desk/fac-admin", "/app/fac-admin")


def has_app_icons() -> bool:
    """Frappe v16's app icons; v15's Desktop Icon has none."""
    return frappe.db.table_exists("Desktop Icon") and frappe.db.has_column("Desktop Icon", "icon_type")


def execute():
    if not has_app_icons():
        return
    (entry,) = frappe.get_hooks("add_to_apps_screen", app_name="frappe_assistant_core")
    for name in frappe.get_all(
        "Desktop Icon",
        filters={"app": "frappe_assistant_core", "icon_type": "App", "link": ["in", OLD_ROUTES]},
        pluck="name",
    ):
        frappe.db.set_value("Desktop Icon", name, "link", entry["route"])
