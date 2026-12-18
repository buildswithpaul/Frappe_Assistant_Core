# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""The FAC tools Flow gets (#35738), as plain data: hooks.py reads it, and
importing it touches neither Flow nor the database. Tools Flow already has
(records, reports, search, running code) are left out."""

# The FAC plugin each offered tool belongs to, and the tool names, in hook order.
FLOW_TOOLS = {
    "migration": (
        "start_import_session",
        "get_import_schema",
        "set_column_mapping",
        "dry_run_import",
        "start_import",
        "set_opening_stock",
        "import_opening_stock",
        "set_opening_invoices",
        "import_opening_invoices",
        "set_opening_balances",
        "import_opening_balances",
        "plan_migration",
        "run_migration_plan",
        "stop_migration_plan",
        "import_chart_of_accounts",
        "replace_chart_of_accounts",
    ),
    "visualization": ("create_dashboard", "create_dashboard_chart", "list_user_dashboards"),
    "faco": (
        "list_insights_dashboards",
        "get_insights_dashboard",
        "get_insights_chart",
        "generate_document",
        "add_crm_activity",
        "convert_crm_lead",
        "get_crm_activity",
        "send_crm_email",
        "reply_to_helpdesk_ticket",
    ),
    "core": ("send_email", "test_as_user", "recent_errors"),
    "data_science": ("extract_file_content",),
}

# A person approves each call of these, never Flow's auto-reviewer: FAC Chat's auto mode still
# asks before a message goes out, a submit or a privileged change. These send messages or post
# submitted records; a tool whose FAC category is privileged is asked about too, whatever its name.
ASK_A_PERSON = frozenset(
    {
        "send_email",
        "send_crm_email",
        "reply_to_helpdesk_ticket",
        "start_import",
        "import_opening_stock",
        "import_opening_invoices",
        "import_opening_balances",
        "import_chart_of_accounts",
        "replace_chart_of_accounts",
        "run_migration_plan",
    }
)

# The user's connected apps, through FAC Cloud (flow/apps.py, #35741).
CONNECTED_APP_TOOLS = ("connected_apps", "call_connected_app")

# The flow_tools hook: the module attribute flow/tools.py or flow/apps.py makes for each tool.
HOOK_PATHS = [
    f"frappe_assistant_core.flow.tools.{name}" for names in FLOW_TOOLS.values() for name in names
] + [f"frappe_assistant_core.flow.apps.{name}" for name in CONNECTED_APP_TOOLS]
