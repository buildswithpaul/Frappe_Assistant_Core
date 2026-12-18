# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""The apps a user connected in FAC Chat, as two Flow tools (#35741).

FAC Cloud holds the connections. It lists them and runs a tool as the user, with the
same blocked tools, sign-in refresh, read-only marks and deadlines as a chat turn
(assistant_runtime.api.connected_apps). Both tools need what FAC Chat's Connections
need: the site on FAC Cloud, FAC Chat on and the user a member. FAC Cloud checks the
seat. FAC's reason for refusing comes back as the tool's result; a failure in FAC Cloud
or the app comes back as a tool error.

Whether a call asks first comes from a fresh listing each time: FAC Cloud refuses a
blocked tool, but a tool the user set to "ask" in FAC Chat is only marked not read-only
in the listing, so a stale listing could run it unasked.
"""

import json

import frappe
from frappe import _
from frappe.flow.lib.tool import Tool

from frappe_assistant_core.flow import approves_everything, site_on_fac_cloud

# Flow waits 120 s for a callback, and listing opens every connection.
LIST_TIMEOUT = 100
TERMS_CODES = ("TERMS_NOT_ACCEPTED", "TERMS_UPDATE_REQUIRED")


class AppFailure(frappe.ValidationError):
    """FAC Cloud or the app could not do what was asked; Flow shows it as the tool's error."""


def _list(*, ctx) -> str:
    refusal = _refusal()
    if refusal:
        return refusal
    apps = _listing()
    if not apps:
        return _("You have not connected any apps. Connect one from Connections in FAC Chat.")
    return json.dumps({"apps": apps}, default=str)


def _call(app: str, tool: str, arguments: dict | None = None, *, ctx) -> str:
    refusal = _refusal()
    if refusal:
        return refusal
    # Flow asked the user already unless the call runs unapproved.
    unapproved = ctx.read_only or approves_everything(ctx.session_id)
    if unapproved and not _is_read_only(app, tool):
        if ctx.read_only:
            raise frappe.PermissionError(
                _("{0} in {1} can change data, so it runs only once the user approves it.").format(tool, app)
            )
        raise frappe.PermissionError(
            _(
                "{0} in {1} can change data, and this chat approves calls by itself, so it does not run here."
            ).format(tool, app)
        )
    result = _client().call_connected_app(_user_id(), app, tool, arguments or {})
    if "error" in result:
        raise AppFailure(_failure(result, app=app, tool=tool))
    text = "\n".join(block.get("text", "") for block in result.get("content") or [])
    if result.get("status") != "success":
        raise AppFailure(text or _("{0} in {1} did not work.").format(tool, app))
    return text


def _refusal() -> str | None:
    """FAC's reason this user can't reach connected apps from here, if there is one."""
    from frappe_assistant_core.chat.api.settings.access import _is_faco_member
    from frappe_assistant_core.chat.gate import is_chat_enabled

    if not site_on_fac_cloud() or _client() is None:
        return _(
            "Connected apps need this site connected to FAC Cloud. An admin can connect it in FAC Chat Settings."
        )
    if not is_chat_enabled():
        return _(
            "Connected apps come from FAC Chat, which is switched off on this site. An admin can switch it on in FAC Chat Settings."
        )
    if not _is_faco_member(frappe.session.user):
        return _(
            "Connected apps need FAC Chat access, which you don't have. An admin can give it to you in FAC Chat Settings."
        )
    return None


def _listing() -> list:
    """The user's apps as FAC Cloud lists them now. Raises AppFailure if it can't."""
    listed = _client(LIST_TIMEOUT).list_connected_apps(_user_id())
    if "error" in listed:
        raise AppFailure(_failure(listed))
    return listed["apps"]


def _failure(result: dict, app: str | None = None, tool: str | None = None) -> str:
    """The SDK's marker for a refusal or an outage, worded for the user."""
    if result.get("_ar_unreachable"):
        if tool and "timed out" in (result.get("error") or ""):
            return _(
                "FAC Cloud did not answer in time. {0} in {1} may still have run, so check before trying again."
            ).format(tool, app)
        return _("FAC Cloud can't be reached right now. Try again in a minute.")
    if result.get("error_code") in TERMS_CODES:
        return _("FAC Cloud's terms need accepting first. Open FAC Chat to accept them, then try again.")
    if result.get("status_code") == 429:
        return _("FAC Cloud is busy right now. Try again in a few seconds.")
    return _("FAC Cloud refused this: {0} Open FAC Chat to check your account.").format(result["error"])


def _is_read_only(app: str, tool: str) -> bool:
    """True when FAC Cloud lists the tool as read-only for this user now. Raises AppFailure
    if it can't list them; a tool it doesn't list counts as one that can change data."""
    for listed in _listing():
        if listed["app"] == app:
            return any(t["name"] == tool and t.get("read_only") for t in listed.get("tools") or [])
    return False


def _needs_approval(arguments: dict) -> bool:
    """Flow shows a card when this raises, as when it answers True."""
    if _refusal():
        return False  # the call only says why it can't run
    return not _is_read_only(arguments.get("app") or "", arguments.get("tool") or "")


def _approval_prompt(arguments: dict) -> str:
    body = json.dumps(arguments.get("arguments") or {}, indent=2, default=str)
    return _("Run {0} in {1}:").format(arguments.get("tool"), arguments.get("app")) + f"\n{body}"


def _client(timeout: float | None = None):
    from frappe_assistant_core.chat.fac_cloud_client import get_fac_cloud_client

    return get_fac_cloud_client(timeout=timeout)


def _user_id() -> str:
    from frappe_assistant_core.chat.api.auth import _ar_user_id

    return _ar_user_id(frappe.session.user)


connected_apps = Tool(
    name="connected_apps",
    description=(
        "List the apps the user connected in FAC Chat (such as GitHub or Google Drive) and the tools "
        "each offers, with their input schema and whether they are read-only. Call this before "
        "call_connected_app. An app with an error can't be used right now."
    ),
    parameters={"type": "object", "properties": {}},
    func=_list,
)

call_connected_app = Tool(
    name="call_connected_app",
    description=(
        "Run one tool of an app the user connected in FAC Chat, as the user. Take app and tool names "
        "and the arguments' shape from connected_apps. A tool that is not read-only asks the user first."
    ),
    parameters={
        "type": "object",
        "properties": {
            "app": {"type": "string", "description": "The app's name, as connected_apps lists it."},
            "tool": {"type": "string", "description": "The tool's name, as connected_apps lists it."},
            "arguments": {
                "type": "object",
                "description": "The tool's arguments, matching its input schema.",
            },
        },
        "required": ["app", "tool"],
    },
    func=_call,
    requires_confirmation=_needs_approval,
    confirm_prompt=_approval_prompt,
    # FAC can't tell whether a connected app's write sends a message or moves money, so a
    # person answers every card, never Flow's reviewer, as for FAC's own sending tools.
    needs_user=True,
    # A call can take FAC Cloud up to eight minutes; Flow waits 120 s for a callback.
    background=True,
)
