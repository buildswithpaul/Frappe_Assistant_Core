# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""FAC's own tools in Flow (#35738).

Flow imports this module through the ``flow_tools`` hook and keeps each tool as a
locked Imported Flow Tool, ``frappe_assistant_core/<name>``. It calls a tool as
the chat's user, and the call goes the way an MCP client's does: the tool must be
switched on in FAC and open to the user, ``_safe_execute`` checks permissions and
arguments and writes the audit row, and the result is shaped and fenced by the
MCP server's own code. A failure FAC reports is returned as its result, as MCP
clients get it, so the audit row of a failed call is kept: Flow rolls back a call
that raises.
"""

import importlib
import inspect
import json

import frappe
from frappe import _

from frappe_assistant_core.flow.offered_tools import ASK_A_PERSON, FLOW_TOOLS

# What the audit log names as the client of a call from Flow.
FLOW_CLIENT = "Frappe Flow"


def _flow_tool(plugin: str, name: str):
    from frappe.flow.lib.tool import Tool

    fac_tool = _fac_tool_class(plugin, name)()

    # Flow passes ctx by name; left unannotated so nothing here imports Flow at module level.
    def run(*, ctx, **arguments):
        return _run(plugin, name, arguments, ctx)

    return Tool(
        name=name,
        description=fac_tool.description,
        parameters=fac_tool.inputSchema,
        func=run,
        requires_confirmation=lambda arguments: _needs_approval(name, arguments),
        needs_user=name in ASK_A_PERSON,
        confirm_prompt=lambda arguments: (
            _question(name, arguments) or json.dumps(arguments, indent=2, default=str)
        ),
    )


def _fac_tool_class(plugin: str, name: str) -> type:
    from frappe_assistant_core.core.base_tool import BaseTool

    module = importlib.import_module(f"frappe_assistant_core.plugins.{plugin}.tools.{name}")
    return next(
        value
        for value in vars(module).values()
        if inspect.isclass(value)
        and issubclass(value, BaseTool)
        and value.__module__ == module.__name__
        and not inspect.isabstract(value)
    )


def _run(plugin: str, name: str, arguments: dict, ctx) -> str:
    from frappe_assistant_core.mcp.tool_adapter import build_tool_dict
    from frappe_assistant_core.mcp.tool_result import finish_tool_result

    tool = _usable_tool(plugin, name)
    if ctx.read_only and not _is_read_only(name):
        raise frappe.PermissionError(
            _("{0} can change data, so it runs only once the user approves it.").format(name)
        )
    if name in ASK_A_PERSON and _approves_everything(ctx.session_id):
        raise frappe.PermissionError(
            _("{0} runs only when a person approves it, and this chat approves calls by itself.").format(name)
        )
    # The audit row says the call came from this Flow chat.
    frappe.local.assistant_client_id = FLOW_CLIENT
    frappe.local.assistant_session_id = ctx.session_id
    try:
        raw = tool._safe_execute(arguments)
    finally:
        frappe.local.assistant_client_id = frappe.local.assistant_session_id = None
    return finish_tool_result(build_tool_dict(tool), raw)["content"][0]["text"]


def _approves_everything(session: str) -> bool:
    """A trigger's chat, or one set to approve every call: no person sees a card."""
    return frappe.db.get_value("Flow Session", session, "approval_mode") == "Auto-approve"


def _usable_tool(plugin: str, name: str):
    """The FAC tool, after the checks FAC's registry makes before any call."""
    from frappe_assistant_core.api.fac_endpoint import _check_assistant_enabled
    from frappe_assistant_core.core.tool_registry import get_tool_registry

    registry = get_tool_registry()
    user = frappe.session.user
    if not _check_assistant_enabled(user):
        raise frappe.PermissionError(_("Assistant access is disabled for user {0}").format(user))
    if not registry._is_tool_accessible(name, user):
        raise frappe.PermissionError(_("Tool '{0}' is not accessible").format(name))
    tool = registry.get_tool(name)
    if not tool:
        # FAC leaves out a tool whose app is missing, such as the CRM tools without Frappe CRM.
        _available, missing = _fac_tool_class(plugin, name)().validate_dependencies()
        raise frappe.ValidationError(missing or _("Tool '{0}' not found").format(name))
    if not registry._check_tool_permission(tool, user):
        raise frappe.PermissionError(_("Permission denied for tool '{0}'").format(name))
    return tool


def _needs_approval(name: str, arguments: dict) -> bool:
    """FAC Chat's rule: a tool that can change data asks first, and so does a call the
    tool itself puts to the user."""
    return not _is_read_only(name) or _question(name, arguments) is not None


def _is_read_only(name: str) -> bool:
    """The tool's category as FAC's MCP endpoint reports it (readOnlyHint), admin override included."""
    from frappe_assistant_core.api.fac_endpoint import _resolve_tool_categories
    from frappe_assistant_core.core.tool_registry import get_tool_registry
    from frappe_assistant_core.utils.tool_category_detector import category_to_annotations

    category = _resolve_tool_categories([name], get_tool_registry()).get(name, "read_write")
    return bool(category_to_annotations(category).get("readOnlyHint"))


def _question(name: str, arguments: dict) -> str | None:
    from frappe_assistant_core.core.tool_registry import get_tool_registry

    tool = get_tool_registry().get_tool(name)
    return tool.confirmation(arguments) if tool else None


def _define_tools() -> None:
    """One module attribute per offered tool. A tool that can't be built is left out and
    logged, so it can't break the others: Flow imports this module for every agent that has
    any of them, and an import that fails stops all of that agent's tools."""
    for plugin, names in FLOW_TOOLS.items():
        for name in names:
            try:
                globals()[name] = _flow_tool(plugin, name)
            except Exception:
                frappe.log_error(title=f"FAC tool {name} not offered to Flow")


_define_tools()
