# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""Flow's Assistant gets FAC's connected-app tools (apps.py) on a site connected to FAC Cloud."""

import frappe

from frappe_assistant_core.flow import flow_installed, site_on_fac_cloud

CONNECTED_APP_TOOLS = ("frappe_assistant_core/connected_apps", "frappe_assistant_core/call_connected_app")


def sync_assistant_tools(*_args) -> None:
    """Flow resets its Assistant's tools to its own on migrate, on any app's install or uninstall,
    and when the site adds its first model. FAC's hooks for each run after Flow's, so they add the
    tools back. Off FAC Cloud the tools could only refuse, so the Assistant goes without them."""
    if not flow_installed():
        return
    from frappe.flow.assistant.assistant import ASSISTANT_AGENT_NAME

    if not frappe.db.exists("Flow Agent", ASSISTANT_AGENT_NAME):
        return
    doc = frappe.get_doc("Flow Agent", ASSISTANT_AGENT_NAME)
    current = [row.tool for row in doc.tools]
    tools = [name for name in current if name not in CONNECTED_APP_TOOLS]
    if site_on_fac_cloud():
        tools += [name for name in CONNECTED_APP_TOOLS if frappe.db.exists("Flow Tool", name)]
    if tools == current:
        return
    doc.set("tools", [{"tool": name} for name in tools])
    # Flow keeps the Assistant's tools from Desk edits; code may change them, as Flow's own sync does.
    doc.save(ignore_permissions=True)
