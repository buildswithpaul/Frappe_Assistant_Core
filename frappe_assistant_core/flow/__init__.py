# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""FAC inside Frappe Flow, the assistant built into Frappe v16.60+ (#35736).

Only this package imports ``frappe.flow``: inside functions here and in tools.py, and at the top of
apps.py, which only Flow imports. So FAC still imports on Frappe v15 and on
v16 sites without Flow.
"""

import importlib.util

import frappe


def flow_installed() -> bool:
    """True on a Frappe that ships Flow."""
    return importlib.util.find_spec("frappe.flow") is not None


def approves_everything(session: str) -> bool:
    """A trigger's chat, or one set to approve every call: no person sees a card."""
    return frappe.db.get_value("Flow Session", session, "approval_mode") == "Auto-approve"


def site_on_fac_cloud() -> bool:
    return frappe.db.get_single_value("FAC Chat Settings", "registration_status") == "Registered"
