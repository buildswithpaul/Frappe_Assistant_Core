# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""What FAC adds to Flow's Assistant: the FAC agent (agents.py) as a sub-agent it can hand work to,
and on a site connected to FAC Cloud the connected-app tools (apps.py). FAC Chat Settings and
hooks.py load this module on every site, so Flow is imported inside functions."""

import frappe

from frappe_assistant_core.flow import flow_installed, site_on_fac_cloud

FAC_AGENT = "FAC"
FAC_AGENT_DOC = f"frappe_assistant_core/{FAC_AGENT}"
# FAC's agent for imports before FAC took them over.
DATA_MIGRATION_DOC = "frappe_assistant_core/Data Migration"
CONNECTED_APP_TOOLS = ("frappe_assistant_core/connected_apps", "frappe_assistant_core/call_connected_app")


def sync_assistant(*_args) -> None:
    """Flow resets its Assistant to its own tools and no sub-agents on migrate, on any app's install
    or uninstall, and when the site adds its first model. FAC's hooks for each run after Flow's, so
    they add FAC's part back. Off FAC Cloud the connected-app tools could only refuse, so the
    Assistant goes without them."""
    if not flow_installed():
        return
    from frappe.flow.assistant.assistant import ASSISTANT_AGENT_NAME

    if not frappe.db.exists("Flow Agent", ASSISTANT_AGENT_NAME):
        return
    doc = frappe.get_doc("Flow Agent", ASSISTANT_AGENT_NAME)
    current_tools = [row.tool for row in doc.tools]
    tools = [name for name in current_tools if name not in CONNECTED_APP_TOOLS]
    if site_on_fac_cloud():
        tools += [name for name in CONNECTED_APP_TOOLS if frappe.db.exists("Flow Tool", name)]
    current_agents = [row.agent for row in doc.sub_agents]
    agents = [name for name in current_agents if name != FAC_AGENT_DOC]
    if frappe.db.exists("Flow Agent", FAC_AGENT_DOC):
        # Attached even while an admin has it disabled: Flow leaves a disabled sub-agent out.
        agents.append(FAC_AGENT_DOC)
        keep_fac_agent_on_a_usable_model()
    if (tools, agents) == (current_tools, current_agents):
        return
    doc.set("tools", [{"tool": name} for name in tools])
    doc.set("sub_agents", [{"agent": name} for name in agents])
    # Flow keeps these from Desk edits; code may change them, as Flow's own sync does.
    doc.save(ignore_permissions=True)


def keep_fac_agent_on_a_usable_model(*_args) -> None:
    """Flow refuses every new Assistant chat while an enabled sub-agent's model is disabled, even a
    chat on another model. So when FAC's is, FAC moves to the Assistant's, or to any enabled chat
    model if the Assistant's is disabled too. Also runs when a Flow Model or Flow Agent is saved."""
    from frappe.flow.assistant.assistant import ASSISTANT_AGENT_NAME

    model = frappe.db.get_value("Flow Agent", FAC_AGENT_DOC, "model")
    if not model or _model_enabled(model):
        return
    usable = frappe.db.get_value("Flow Agent", ASSISTANT_AGENT_NAME, "model")
    if not usable or not _model_enabled(usable):
        usable = frappe.db.get_value(
            "Flow Model", {"enabled": 1, "embedding": 0}, "name", order_by="creation asc"
        )
    if usable:
        # The agent may be open in Desk, or be the one just saved: leave its timestamp alone.
        frappe.db.set_value("Flow Agent", FAC_AGENT_DOC, "model", usable, update_modified=False)


def _model_enabled(model: str) -> bool:
    return bool(frappe.db.get_value("Flow Model", model, "enabled"))


def on_registration_change() -> None:
    """FAC Chat Settings, once the site joins or leaves FAC Cloud: the FAC agent gains or loses the
    tools that need it, and the Assistant the connected apps, now rather than at the next migrate."""
    if not flow_installed():
        return
    # Without the agent the site has no model yet, and on_new_model writes it later.
    if frappe.db.exists("Flow Agent", FAC_AGENT_DOC):
        from frappe.flow.lib.agent import sync_agents

        sync_agents()
    sync_assistant()


def retire_data_migration() -> None:
    """after_migrate: the FAC agent does what Data Migration did. Flow never removes an agent its app
    stops declaring, and chats and runs keep pointing at it, so it is disabled, not deleted."""
    if (
        flow_installed()
        and frappe.db.exists("Flow Agent", FAC_AGENT_DOC)
        and frappe.db.get_value("Flow Agent", DATA_MIGRATION_DOC, "enabled")
    ):
        frappe.db.set_value("Flow Agent", DATA_MIGRATION_DOC, "enabled", 0)
