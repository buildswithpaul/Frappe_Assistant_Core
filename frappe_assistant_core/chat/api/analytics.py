# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""Usage analytics — admin-only team-wide dashboards and conversation drill-down."""

from datetime import datetime, time

import frappe
from frappe import _
from frappe.utils import add_days, getdate, today

from frappe_assistant_core.flow import flow_installed

from ._helpers import (
    _not_registered_error,
    _safe_error,
)

# Allowlist: only these AR keys reach a member; anything team-wide stays out.
# ``breakdown`` is not one of them: it is rebuilt field by field in ``_own_breakdown``.
MY_USAGE_KEYS = ("period", "summary", "daily", "by_model", "by_source")
BREAKDOWN_WINDOWS = ("cycle", "previous")
# A window's "used" and "quota" are workspace totals, so a member gets neither.
MY_WINDOW_KEYS = ("start", "end")
MY_SPENDER_KEYS = ("kind", "user_id", "credits", "groups", "sources", "models", "daily")

# FAC Cloud bills a /v1 call (Flow's site key, or a key made in FAC Cloud Admin)
# as user "api-key:<key name>". A key is not a person: "Usage by User" leaves it
# out, and its credits still show in the total and under the "API" source.
API_KEY_USER_PREFIX = "api-key:"


def _get_client():
    """Get AR client, returning None if not registered."""
    from frappe_assistant_core.chat.fac_cloud_client import get_fac_cloud_client

    return get_fac_cloud_client()


def _is_admin() -> bool:
    """Check if the current user has System Manager role."""
    return "System Manager" in frappe.get_roles(frappe.session.user)


def _require_admin() -> None:
    """Reject non-admins. Usage analytics are team-wide and admin-only."""
    if not _is_admin():
        frappe.throw(_("Only administrators can view usage analytics."), frappe.PermissionError)


def _people_only(rows: list[dict]) -> list[dict]:
    """Drop API key rows from ``by_user``; FAC Cloud before this change still sends them."""
    return [row for row in rows if not str(row.get("user_id") or "").lower().startswith(API_KEY_USER_PREFIX)]


def _with_full_names(rows: list[dict]) -> list[dict]:
    """Add ``full_name`` to each usage row, matching ``user_id`` the way AR keys a user.

    AR keys a user by the User docname when it contains "@", else by User.email (see
    ``auth._ar_user_id``). So a user whose email changed after they were seated is still
    reported under the old docname. Match both, docname first, case-insensitively.
    Unknown users get None.
    """
    ids = [row["user_id"] for row in rows if row.get("user_id")]
    names: dict[str, str] = {}
    if ids:
        users = frappe.get_all(
            "User",
            or_filters={"name": ["in", ids], "email": ["in", ids]},
            fields=["name", "email", "full_name"],
        )
        for user in users:
            if "@" in (user.get("name") or ""):
                names[user["name"].lower()] = user["full_name"]
        for user in users:
            if user.get("email"):
                names.setdefault(user["email"].lower(), user["full_name"])
    for row in rows:
        row["full_name"] = names.get(str(row.get("user_id") or "").lower()) or None
    return rows


def _with_spender_names(breakdown: dict) -> None:
    """Add ``full_name`` to the person spenders of every window."""
    _with_full_names(
        [
            spender
            for window in breakdown.values()
            for spender in window.get("spenders") or []
            if spender.get("kind") == "person"
        ]
    )


def _own_window(window: dict, user_id: str) -> dict:
    """One member's copy of a breakdown window, built from named fields only."""
    own = {key: window.get(key) for key in MY_WINDOW_KEYS}
    # AR keeps the casing stored on the usage row. ``user_id`` is never empty here.
    own["spenders"] = [
        {key: spender.get(key) for key in MY_SPENDER_KEYS}
        for spender in window.get("spenders") or []
        if str(spender.get("user_id") or "").lower() == user_id.lower()
    ]
    return own


def _own_breakdown(breakdown: dict | None, user_id: str) -> dict | None:
    """One member's copy of the breakdown, or None when AR sends none."""
    if not breakdown:
        return None
    return {name: _own_window(breakdown.get(name) or {}, user_id) for name in BREAKDOWN_WINDOWS}


def _creation_window(start_date: str | None, end_date: str | None) -> list[datetime] | None:
    """First and last instant of the two dates, or None unless both are sent."""
    if not (start_date and end_date):
        return None
    start, end = getdate(start_date), getdate(end_date)
    if start > end:
        frappe.throw(_("Start date cannot be after end date."))
    return [datetime.combine(start, time.min), datetime.combine(end, time.max)]


def _user_docnames(user: str) -> list[str]:
    """The ``FAC Chat Message.user`` values for an AR user id: a User docname or email.

    An id that matches no User is returned as it is, so the filter is never dropped.
    """
    names = frappe.get_all("User", or_filters={"name": user, "email": user}, pluck="name")
    return names or [user]


@frappe.whitelist(methods=["GET"])
def get_analytics_data(days: int = 30):
    """
    Get team-wide token usage analytics.

    Args:
        days: Time range in days (7, 30, or 90)

    Returns:
        dict with period, summary, daily, by_user (each with full_name), by_model, by_source,
        breakdown (when FAC Cloud sends it; person spenders carry full_name), is_admin
    """
    _require_admin()

    try:
        client = _get_client()
        if not client:
            return {"error": _not_registered_error()}

        result = client.get_token_analytics(days=int(days), user_id=None)
        result["by_user"] = _with_full_names(_people_only(result.get("by_user") or []))
        _with_spender_names(result.get("breakdown") or {})
        result["is_admin"] = True
        return result

    except Exception as e:
        frappe.log_error(title="FACO Analytics Error", message=f"Error fetching analytics: {e!s}")
        return {"error": _safe_error(e, "FACO Analytics Error")}


@frappe.whitelist(methods=["GET"])
def get_my_usage(days: int | None = 30) -> dict:
    """
    Get the session user's own token usage. Open to any logged-in member.

    The scope is set here from the session, never from a request parameter, so a
    member cannot read anyone else's usage. ``by_user`` is dropped: it only holds
    team-wide rows. ``breakdown`` is cut down to the member's own spender.

    Args:
        days: Time range in days (7, 30, or 90; anything else becomes 30)

    Returns:
        dict with period, summary, daily, by_model, by_source, breakdown (None when FAC Cloud
        sends none), flow (True when this site's Frappe ships Flow)
    """
    from .auth import _ar_user_id

    user_id = _ar_user_id(frappe.session.user) if frappe.session.user != "Guest" else None
    if not user_id:
        frappe.throw(_("Log in to view your usage."), frappe.PermissionError)

    try:
        days = int(days)
    except (TypeError, ValueError):
        days = 30
    if days not in (7, 30, 90):
        days = 30

    try:
        client = _get_client()
        if not client:
            return {"error": _not_registered_error()}

        result = client.get_token_analytics(days=days, user_id=user_id) or {}
        usage = {key: result.get(key) for key in MY_USAGE_KEYS}
        usage["breakdown"] = _own_breakdown(result.get("breakdown"), user_id)
        usage["flow"] = flow_installed()
        return usage

    except Exception as e:
        frappe.log_error(title="FACO Analytics Error", message=f"Error fetching my usage: {e!s}")
        return {"error": _safe_error(e, "FACO Analytics Error")}


@frappe.whitelist(methods=["GET"])
def get_conversation_analytics(
    days: int = 30,
    limit: int = 50,
    offset: int = 0,
    start_date: str | None = None,
    end_date: str | None = None,
    user: str | None = None,
):
    """
    Get team-wide per-conversation credit breakdown.

    Sourced from local FAC Chat Message rows, which are authoritative under
    zero retention — AR stores no conversations, so the SDK has nothing to
    return. FAC mirrors every turn locally regardless of the app's retention
    mode, so this works uniformly. Aggregates across all users (admin view)
    unless ``user`` is given.

    Args:
        days: Time range in days (7, 30, or 90), used unless both dates are sent
        limit: Page size (default: 50)
        offset: Pagination offset (default: 0)
        start_date: First day of the window (YYYY-MM-DD)
        end_date: Last day of the window, included
        user: Only this user's conversations (User docname or email)

    Returns:
        dict with conversations (most credits first), summary, pagination
    """
    _require_admin()
    # Outside the try: a reversed window is the caller's mistake, not an analytics failure.
    window = _creation_window(start_date, end_date)

    try:
        from ._conversation_analytics_local import build_conversation_list

        if window:
            filters = {"creation": ["between", window]}
        else:
            days = int(days)
            if days not in (7, 30, 90):
                days = 30
            filters = {"creation": [">=", add_days(today(), -days)]}
        if user:
            filters["user"] = ["in", _user_docnames(user)]

        # Archived conversations are included on purpose. Archiving hides a
        # conversation from the user's chat list; it is not erasure (GDPR
        # erase deletes the rows outright). Their credits are still counted by
        # every other panel on this page, so excluding them here reported
        # spend with nothing to attribute it to. ``get_message_credits`` never
        # filtered on it either, so the drill-down already returned them.
        rows = frappe.get_all(
            "FAC Chat Message",
            filters=filters,
            fields=[
                "session_id",
                "role",
                "content",
                "credits_used",
                "timestamp",
                "user",
                "idx",
            ],
            order_by="creation asc",
            limit_page_length=0,
        )
        result = build_conversation_list(rows, limit=int(limit), offset=int(offset))
        result["is_admin"] = True
        return result

    except Exception as e:
        frappe.log_error(
            title="FACO Analytics Error", message=f"Error fetching conversation analytics: {e!s}"
        )
        return {"error": _safe_error(e, "FACO Analytics Error")}


@frappe.whitelist(methods=["GET"])
def get_message_credits(conversation_id: str | None = None):
    """
    Get per-message credit breakdown for a conversation.

    Reads the conversation's local FAC Chat Message rows (authoritative under
    zero retention) ordered by message index.

    Args:
        conversation_id: The conversation to drill into

    Returns:
        dict with conversation metadata, messages with credits, totals
    """
    _require_admin()

    if not conversation_id:
        frappe.throw(_("conversation_id is required"))

    try:
        from ._conversation_analytics_local import build_message_credits

        rows = frappe.get_all(
            "FAC Chat Message",
            filters={"session_id": conversation_id},
            fields=[
                "message_id",
                "role",
                "content",
                "model",
                "model_breakdown",
                "credits_used",
                "timestamp",
                "user",
                "tool_calls",
                "idx",
            ],
            order_by="idx asc",
            limit_page_length=0,
        )
        if not rows:
            frappe.throw(_("Conversation not found"), frappe.DoesNotExistError)
        return build_message_credits(conversation_id, rows)

    except frappe.DoesNotExistError:
        raise
    except Exception as e:
        frappe.log_error(title="FACO Analytics Error", message=f"Error fetching message credits: {e!s}")
        return {"error": _safe_error(e, "FACO Analytics Error")}
