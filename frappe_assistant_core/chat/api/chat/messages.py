# Frappe Assistant Core - Send / Resume Message API
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""Whitelisted endpoints that initiate or resume an AR chat stream.

Both endpoints save state synchronously, then start the SSE relay through
``_start_relay``: an RQ job on ``faco_relay`` when the setting is on and a
relay worker listens, else the bounded background pool defined in this
module. The relay itself lives in ``relay.py``.
"""

from __future__ import annotations

import json
from concurrent.futures import Future, ThreadPoolExecutor
from typing import NamedTuple

import frappe
from frappe import _

from frappe_assistant_core.chat.doctype.fac_chat_project.fac_chat_project import (
    FACChatProject,
    project_addendum,
)
from frappe_assistant_core.chat.embed.page_context import FAC_PAGE, render_page_context, storable_context
from frappe_assistant_core.marketplace import migration
from frappe_assistant_core.marketplace.usage import record_use, surface_of

from .._rate_limits import (
    rate_limit,
    session_user_or_ip,
)
from ..chat import live_turn, relay_dispatch, relay_shutdown
from ..chat.cancel import _is_open_turn
from ..chat.cancel import clear as clear_cancel
from ..chat.conversation_files import conversation_files_addendum
from ..chat.helpers import (
    _attach_files_to_message,
    _is_processing_restricted,
    _release_message_files,
)
from ..chat.relay import (
    _relay_ar_interrupt_resume,
    _relay_ar_stream,
)
from ..chat.sessions import conversation_row
from ..models import usable_saved_model

# Bounded thread pool for relaying AR SSE streams to Socket.IO. Replaces
# unbounded ``threading.Thread`` spawning (FACO-H14). Workers are daemon
# so they don't block process shutdown. Overflow currently queues inside
# the executor — bounded-queue rejection is a documented follow-up.
_relay_pool = ThreadPoolExecutor(max_workers=20, thread_name_prefix="faco-relay")
# After the pool exists: on exit, running relays get a deadline before the pool is joined.
relay_shutdown.install()

RESTART_RETRY_AFTER_SECONDS = 2


class RelayUnavailable(Exception):
    """This worker is restarting and cannot run a relay; the client should send again."""


def _submit_relay(fn, *args, **kwargs) -> Future:
    if relay_shutdown.is_draining():
        raise RelayUnavailable
    try:
        return _relay_pool.submit(fn, *args, **kwargs)
    except RuntimeError as e:
        # A worker on its way out has shut its executor down.
        if "cannot schedule new futures" in str(e):
            raise RelayUnavailable from e
        raise


def _retry_ack() -> dict:
    return {
        "status": "retry",
        "retry_after": RESTART_RETRY_AFTER_SECONDS,
        "message": _("Server restarting, retrying…"),
    }


def _discard_unsent_user_message(message_name: str, session_id: str) -> None:
    """Remove a user row whose turn never ran, so the client's re-send is the only copy."""
    from frappe_assistant_core.chat.doctype.fac_chat_conversation.fac_chat_conversation import (
        FACChatConversation,
    )

    _release_message_files(message_name)
    frappe.delete_doc("FAC Chat Message", message_name, ignore_permissions=True)
    FACChatConversation.untouch(session_id)
    frappe.db.commit()  # nosemgrep: frappe-manual-commit — background thread / streaming context (not a request handler), explicit commit required to flush progress to DB.


def _mark_turn_started(
    session_id: str,
    *,
    message_id: str | None = None,
    restricted: bool = False,
    client_turn: str | None = None,
    relay: str | None = None,
) -> str | None:
    """Write the starting live-turn entry; never let a Redis failure block the turn.

    Nothing is kept for GDPR-restricted users. The live snapshot is a convenience
    for surfaces joining mid-turn, so on failure the turn just runs without it.
    """
    if restricted:
        return None
    try:
        return live_turn.start(session_id, message_id=message_id, client_turn=client_turn, relay=relay)
    except Exception as e:
        frappe.logger("fac_live_turn").warning(f"Could not mark turn started for {session_id}: {e!s}")
        return None


def _relay_in_job(*, in_process: bool, restricted: bool) -> bool:
    """Whether a turn's relay runs as a faco_relay job. Decided once per turn, before its draining check.

    In a job, a draining web worker can still accept the turn: the relay will not run in it. A
    GDPR-restricted turn never runs as a job, so its content is never kept in the queue's Redis.
    A failure deciding (the setting's column not migrated yet, Redis down) sends the turn to the pool.
    """
    if in_process or restricted:
        return False
    try:
        return relay_dispatch.use_job_relay()
    except Exception as e:
        frappe.logger("faco.relay").warning(f"Relay dispatch decision failed, using the pool: {e!s}")
        return False


class RelayStart(NamedTuple):
    """The live-turn entry a relay starts under, and where the relay runs.

    ``job`` is the caller's ``_relay_in_job`` answer when it already asked (for its draining
    check); None lets ``_start_relay`` ask.
    """

    session_id: str
    restricted: bool
    message_id: str | None = None
    client_turn: str | None = None
    in_process: bool = False
    job: bool | None = None


def _start_relay(start: RelayStart, fn, *args, **kwargs) -> Future | None:
    """Mark the turn started and run ``fn`` as a faco_relay job (None) or on the pool (its Future).

    A job that cannot be enqueued falls back to the pool, never refuses the turn.
    """
    if start.job is None:
        job = _relay_in_job(in_process=start.in_process, restricted=start.restricted)
    else:
        job = start.job
    mark = {"restricted": start.restricted, "message_id": start.message_id, "client_turn": start.client_turn}
    if job:
        turn = _mark_turn_started(start.session_id, relay="job", **mark)
        try:
            relay_dispatch.enqueue_relay(
                fn, args, {**kwargs, "live_turn_token": turn}, job_id=relay_dispatch.relay_job_id(turn)
            )
            return None
        except relay_dispatch.RelayQueueUnavailable as e:
            frappe.logger("faco.relay").warning(
                f"Relay job not enqueued for {start.session_id}, running in-process: {e!s}"
            )
        except Exception:
            if turn:
                live_turn.clear(start.session_id, turn)
            raise
        # The job-marked entry is replaced by the pool turn's own.
        if turn:
            live_turn.clear(start.session_id, turn)

    turn = _mark_turn_started(start.session_id, **mark)
    try:
        return _submit_relay(fn, *args, live_turn_token=turn, **kwargs)
    except Exception:
        if turn:
            live_turn.clear(start.session_id, turn)
        raise


def _effective_model_id(model_id: str | None) -> str | None:
    """The model a turn runs on: the client's explicit choice, else the user's saved one.

    "auto" is an explicit choice and stays "auto". A client that sends nothing (a fresh browser,
    the Desk widget before its model list loads, the Raven bot) gets the saved model while the
    user can still use it, else None so AR applies its own default.
    """
    return (model_id or "").strip() or usable_saved_model() or None


# The clients that send turns. FAC Cloud picks each one's tools by this name, so a turn's own
# claim is kept only when it is one of these.
KNOWN_CLIENT_TYPES = frozenset({"widget", "spa", "mobile", "api", "raven"})


def _effective_client_type(client_type: str | None) -> str:
    """The client a turn is filtered for. The widget, the chat app, the mobile app and Raven name
    themselves; an omitted or unknown value is "api", which FAC Cloud offers no browser tools (the
    chat app is offered the page screenshot now, so it is no longer a safe default)."""
    return client_type if isinstance(client_type, str) and client_type in KNOWN_CLIENT_TYPES else "api"


def _flag(value) -> bool:
    """Coerce a composer toggle to a real bool.

    The SPA posts JSON so this arrives as a bool, but the Desk widget calls the
    same endpoint form-encoded, where it arrives as the string "true"/"false".
    """
    if isinstance(value, str):
        return value.strip().lower() in ("1", "true", "yes")
    return bool(value)


EFFORT_LEVELS = ("off", "low", "medium", "high", "xhigh", "max")


def _conversation_project(session_id: str, fallback: str | None) -> str | None:
    """The project whose instructions apply to this turn.

    The conversation row decides once it exists. Before that — and always for a
    user under processing restriction (M15), whose messages are never persisted —
    the client's project is used if the caller owns it.
    """
    row = frappe.db.get_value(
        "FAC Chat Conversation", {"name": session_id, "user": frappe.session.user}, ["project"], as_dict=True
    )
    if row:
        return row.project if FACChatProject.is_owned(row.project) else None
    return fallback if FACChatProject.is_owned(fallback) else None


def _conversation_addendum(session_id: str, restricted: bool, project: str | None = None) -> str | None:
    """The project's instructions, then every file attached so far, for this turn's system prompt.

    Rebuilt on every send, resume and continue: AR rebuilds the system prompt each
    turn, so a block left off any one path is missing from that turn. A user under
    processing restriction (M15) has no persisted messages, so no files to list.
    """
    parts = [
        project_addendum(_conversation_project(session_id, project)),
        None if restricted else conversation_files_addendum(session_id, frappe.session.user),
    ]
    return "".join(p for p in parts if p) or None


def _turn_addendum(
    session_id: str,
    restricted: bool,
    project: str | None = None,
    *,
    caller: str | None = None,
    signals: str | None = None,
    page: str | None = None,
) -> str | None:
    """The whole system-prompt addendum of one turn, in the one order every path sends it.

    AR caches the system prompt with the addendum in its prefix, so a resume, continue or
    retry that sends its turn's addendum differently misses the whole cache.
    """
    parts = [caller, _conversation_addendum(session_id, restricted, project), signals, page]
    return "".join(p for p in parts if p) or None


def _stored_turn_addendum(session_id: str, restricted: bool, project: str | None, user_row) -> str | None:
    """The addendum a stored turn sent, rebuilt from its user row.

    The caller's own addendum is not stored, so it is not re-sent. Without a row (a user
    under processing restriction) only the conversation's part can be rebuilt.
    """
    if not user_row:
        return _turn_addendum(session_id, restricted, project)
    return _turn_addendum(
        session_id,
        restricted,
        project,
        signals=user_row.get("client_signals"),
        page=_stored_page_addendum(user_row),
    )


def _resumed_turn_addendum(
    session_id: str, restricted: bool, project: str | None, message_id: str | None
) -> str | None:
    """The addendum the paused or truncated turn ``message_id`` sent, for its resume or continue."""
    # A restricted user's turn persisted no row; an older row would be another turn's.
    row = None if restricted else _turn_user_row(session_id, message_id)
    return _stored_turn_addendum(session_id, restricted, project, row)


def _with_project_context(context: dict | None, session_id: str, project: str | None) -> dict | None:
    """The relay context for this turn, carrying the conversation's project when it has one."""
    resolved = _conversation_project(session_id, project)
    if not resolved:
        # A client-supplied project_id is never trusted: only an owned project reaches AR.
        if not context or "project_id" not in context:
            return context
        return {k: v for k, v in context.items() if k != "project_id"} or None
    return {**(context or {}), "project_id": resolved}


def _effort(value) -> str | None:
    """A composer thinking level, or None when absent or not one we know."""
    if not isinstance(value, str):
        return None
    level = value.strip().lower()
    return level if level in EFFORT_LEVELS else None


_MAX_SIGNAL_COUNT = 999
_MAX_SIGNAL_AGE_S = 3600


def _clamp_int(value, maximum: int = _MAX_SIGNAL_COUNT) -> int:
    """Coerce a client-supplied count to a sane int. Anything odd becomes 0.

    ``int(float('inf'))`` raises ``OverflowError``, not ``ValueError`` — a bare
    ``Infinity`` JSON token (which ``json.loads`` accepts by default) reaches
    here as exactly that float, so it must be caught alongside the usual
    TypeError/ValueError from a non-numeric value.
    """
    try:
        number = int(value)
    except (TypeError, ValueError, OverflowError):
        return 0
    return max(0, min(number, maximum))


def _render_client_signals(raw) -> str:
    """Turn client-reported browser signals into a fixed sentence.

    The client supplies COUNTS ONLY. The wording is owned here so a hand-rolled
    or compromised caller cannot write prose into the system prompt — which is
    what passing the sentence itself would allow.

    This function's entire job is to be exception-proof against a
    client-controlled string reaching a message the user has already had
    persisted — a blanket guard backs the specific ones below.
    """
    try:
        return _render_client_signals_unguarded(raw)
    except Exception:
        return ""


def _render_client_signals_unguarded(raw) -> str:
    if not raw:
        return ""

    data = raw
    if isinstance(data, str):
        try:
            data = json.loads(data)
        # ValueError, not just JSONDecodeError: an oversized bare integer
        # literal (4300+ digits) trips CPython's int-string-conversion guard
        # inside json.loads itself as a plain ValueError.
        except ValueError:
            return ""
    if not isinstance(data, dict):
        return ""

    errors = data.get("recent_errors")
    if not isinstance(errors, dict):
        return ""

    console = _clamp_int(errors.get("console"))
    failed = _clamp_int(errors.get("failed_requests"))
    if not console and not failed:
        return ""

    age = _clamp_int(errors.get("newest_age_s"), maximum=_MAX_SIGNAL_AGE_S)

    return (
        "\n\n## Browser Signals\n\n"
        f"The user's browser has recorded {console} console error(s) and "
        f"{failed} failed network request(s) in the recent past "
        f"(most recent about {age}s ago). "
        "If their message concerns something not working, call "
        "`browser_capture_diagnostics` before answering — it returns the "
        "error type and the server's error message (the traceback too, when "
        "available) behind those counts. This is the expected first action, "
        "not an extra tool call."
    )


def _assert_session_owner(session_id: str) -> None:
    """Refuse to drive a conversation the caller does not own.

    Mirrors the check in ``cancel_stream``. A session with no persisted
    messages has no owner to compare against (zero retention, or M15
    processing restriction), so it passes.
    """
    owner = frappe.db.get_value(
        "FAC Chat Message",
        {"session_id": session_id},
        "user",
        order_by="creation desc",
    )
    if owner and owner != frappe.session.user and "System Manager" not in frappe.get_roles():
        frappe.throw(_("You can only continue your own conversation"), frappe.PermissionError)


def start_turn(
    session_id: str,
    message: str,
    *,
    context: dict | None = None,
    include_context: bool = True,
    file_urls: list[str] | None = None,
    model_id: str | None = None,
    attachments: list[dict] | None = None,
    system_prompt_addendum: str | None = None,
    client_type: str | None = None,
    web_search: bool | None = None,
    thinking_enabled: bool | None = None,
    reasoning_effort: str | None = None,
    client_signals: str | None = None,
    client_turn_id: str | None = None,
    project: str | None = None,
    confirm_low_balance: bool | None = None,
    in_process: bool = False,
) -> Future | None:
    """Gate, persist and relay one turn for the session user.

    send_message is its HTTP face. A non-browser surface (the Raven bot) calls it directly, so
    the gate, persistence and relay are the same for every way into FACO. Returns the relay's
    Future, or None when the relay runs as a faco_relay job; ``in_process`` keeps it in this
    process (always a Future), for a caller that follows the relay through process-local state.
    """
    # The widget in another Frappe app sends its page; the server writes the prompt line, and
    # the message stores it in a shape FAC Chat Message accepts.
    page_addendum = render_page_context(context)
    context = storable_context(context)
    signal_addendum = _render_client_signals(client_signals)
    file_urls = list(dict.fromkeys(file_urls or []))
    attachments = attachments or []

    _assert_session_owner(session_id)

    # Check if user can use FACO
    from ..settings import can_use_faco

    access_check = can_use_faco()
    if not access_check.get("can_use"):
        frappe.throw(access_check.get("reason", _("Cannot use FACO")))

    # FACO-M15: respect GDPR Article 18 processing restriction. When set,
    # skip message persistence entirely — the chat still runs (AR handles
    # the turn in-memory), but no content survives in FACO Message.
    restricted = _is_processing_restricted(frappe.session.user)

    # A pool turn is refused before anything is saved; the client sends the turn again.
    job = _relay_in_job(in_process=in_process, restricted=restricted)
    if not job and relay_shutdown.is_draining():
        raise RelayUnavailable

    _open_turn(session_id, client_turn_id)

    # Save user message to database
    from frappe_assistant_core.chat.doctype.fac_chat_message.fac_chat_message import (
        FACChatMessage,
    )
    from frappe_assistant_core.chat.doctype.fac_chat_session_state.fac_chat_session_state import (
        FACChatSessionState,
    )

    user_msg = None
    if not restricted:
        user_msg = FACChatMessage.create_message(
            session_id=session_id,
            role="user",
            content=message,
            context=context if include_context and context else None,
            project=project,
            # Stored so a resume, continue or retry re-sends the sentence this turn sent.
            client_signals=signal_addendum,
        )
        # Attach files to the message — only meaningful when we persisted one.
        if file_urls:
            _attach_files_to_message(file_urls, user_msg.name)
        _snapshot_pre_turn(session_id, user_msg.name)
        # The relay runs on its own connection before this request commits, and a low-balance
        # refusal hands these links back, so the message and its links commit before it starts.
        frappe.db.commit()  # nosemgrep: frappe-manual-commit — the relay thread reads these rows on its own connection.

    # Prepare prompt - send the original user message to AR (not enriched with file content)
    # File content goes via system_prompt_addendum so it reaches the LLM without polluting
    # the stored user message in conversation history.
    full_prompt = message

    system_prompt_addendum = _turn_addendum(
        session_id,
        restricted,
        project,
        caller=system_prompt_addendum,
        signals=signal_addendum,
        page=page_addendum,
    )

    # Zero-retention: load the client-held session blob to round-trip to AR.
    # Skipped for restricted users — we never load or store their state.
    session_state = None if restricted else FACChatSessionState.load_wire(session_id)

    try:
        relay = _launch_turn(
            session_id,
            full_prompt,
            message,
            context,
            # None under M15 restriction — relay tolerates.
            user_msg.name if user_msg is not None else None,
            session_state,
            restricted,
            model_id=model_id,
            attachments=attachments,
            system_prompt_addendum=system_prompt_addendum,
            client_type=client_type,
            web_search=web_search,
            thinking_enabled=thinking_enabled,
            reasoning_effort=reasoning_effort,
            client_turn_id=client_turn_id,
            project=project,
            confirm_low_balance=confirm_low_balance,
            in_process=in_process,
            job=job,
        )
    except RelayUnavailable:
        if user_msg is not None:
            _discard_unsent_user_message(user_msg.name, session_id)
        raise

    # A "Send anyway" resend was already counted when AR refused it for low balance.
    if not restricted and not _flag(confirm_low_balance):
        record_use("turn", None, _turn_surface(client_type))
    return relay


def _turn_surface(client_type: str | None) -> str:
    """The surface a turn came from. Raven calls start_turn outside any request, with no User-Agent."""
    user_agent = frappe.get_request_header("User-Agent") if getattr(frappe.local, "request", None) else None
    return surface_of(_effective_client_type(client_type), user_agent)


def _snapshot_pre_turn(session_id: str, user_msg_name: str) -> None:
    """Keep the state Retry restarts from; a failure only costs Retry, never the send."""
    from frappe_assistant_core.chat.doctype.fac_chat_session_state.fac_chat_session_state import (
        FACChatSessionState,
    )

    try:
        FACChatSessionState.snapshot_pre_turn(session_id, frappe.session.user, user_msg_name)
    except Exception:
        frappe.log_error(title="FAC pre-turn snapshot failed", message=f"session_id={session_id}")


def _open_turn(session_id: str, client_turn_id: str | None) -> None:
    """End what the previous turn left behind before a new one is accepted."""
    # A Stop raised before this point belongs to an earlier turn, unless it
    # names this request (cancel.clear).
    clear_cancel(session_id, keep_turn=client_turn_id)

    # A new turn names its own client; the chat app's claim on the last one ends here.
    from frappe_assistant_core.plugins.faco.tools.browser_bridge import release_session_claim

    release_session_claim(session_id)


def _launch_turn(
    session_id: str,
    prompt: str,
    message: str,
    context: dict | None,
    user_msg_name: str | None,
    session_state: dict | None,
    restricted: bool,
    *,
    model_id: str | None = None,
    attachments: list[dict] | None = None,
    system_prompt_addendum: str | None = None,
    client_type: str | None = None,
    web_search: bool | None = None,
    thinking_enabled: bool | None = None,
    reasoning_effort: str | None = None,
    client_turn_id: str | None = None,
    project: str | None = None,
    confirm_low_balance: bool | None = None,
    in_process: bool = False,
    job: bool | None = None,
) -> Future | None:
    """Queue the relay for a turn whose user row is saved; returns the relay's Future, or None for a job."""
    effort = _effort(reasoning_effort)
    if effort is not None:
        thinking_enabled = effort != "off"

    return _start_relay(
        RelayStart(session_id, restricted, client_turn=client_turn_id, in_process=in_process, job=job),
        _relay_ar_stream,
        session_id,
        prompt,
        message,
        _with_project_context(context, session_id, project),
        user_msg_name,
        frappe.session.user,
        frappe.local.site,
        _effective_model_id(model_id),
        attachments or [],
        system_prompt_addendum,
        _effective_client_type(client_type),
        session_state,
        restricted,
        # None must reach AR as absence (search available), not as an explicit
        # off — only coerce when the caller actually supplied a value.
        web_search=_flag(web_search) if web_search is not None else None,
        thinking_enabled=_flag(thinking_enabled) if thinking_enabled is not None else None,
        reasoning_effort=effort,
        confirm_low_balance=_flag(confirm_low_balance) or None,
    )


@frappe.whitelist(methods=["POST"])
@rate_limit(session_user_or_ip, limit=30, seconds=60)
def send_message(
    session_id: str,
    message: str,
    context: str | None = None,
    include_context: bool = True,
    file_urls: str | None = None,
    model_id: str | None = None,
    attachments: str | None = None,
    system_prompt_addendum: str | None = None,
    client_type: str | None = None,
    web_search: bool | None = None,
    thinking_enabled: bool | None = None,
    reasoning_effort: str | None = None,
    client_signals: str | None = None,
    client_turn_id: str | None = None,
    project: str | None = None,
    confirm_low_balance: bool | None = None,
) -> dict:
    """
    Send a message to FACO and stream AI response via Socket.IO.

    This endpoint saves the user message, then spawns a background thread
    that relays the SSE stream from AR to the frontend via Socket.IO.

    Args:
            session_id (str): Conversation session ID
            message (str): User's message
            context (str): JSON string of page context (deprecated - LLM uses browser tools instead)
            include_context (bool): Whether to include page context in prompt (deprecated)
            file_urls (str): JSON array of file URLs to attach
            model_id (str): Optional model ID to use for this request (per-request model selection)
            attachments (str): JSON array of attachments for Vision API
                    Each: {type: "image", format: "png|jpeg|...", data: "<base64>", name: "...", file_url: "..."}
            system_prompt_addendum (str): Optional per-request addition to the system prompt (e.g., onboarding mode)
            web_search (bool): Composer toggle for AR web search. Defaults to None — absence must
                    reach AR as absence (AR treats it as "search available"), not as an explicit
                    off; only a caller-supplied True/False turns it on/off. May arrive as "true"/
                    "false" strings from the form-encoded Desk widget; coerced via ``_flag``.
            thinking_enabled (bool): Composer toggle for AR extended thinking. Same None-vs-explicit
                    semantics and coercion as web_search.
            reasoning_effort (str): Composer thinking level — off/low/medium/high/xhigh/max. When valid it also sets thinking_enabled, so an AR that predates levels still honours on/off.
            client_signals (str): JSON of counts-only browser signals from the widget,
                    e.g. {"recent_errors": {"console": 2, "failed_requests": 1,
                    "newest_age_s": 4}}. Counts are read; any other content is ignored.
                    The rendered wording is owned by the server, never the client.
            client_turn_id (str): The client's id for this request. A Stop
                    (cancel_stream) that already names it is kept by this accept.
            project (str): The caller's project for a chat that has no conversation row yet;
                    ignored once the row exists.
            confirm_low_balance (bool): Set by "Send anyway" after AR refused this message
                    because the balance may not cover it; AR then runs the turn.

    Returns:
            dict: Acknowledgment that processing has started; ``conversation`` is the caller's
            sidebar row (None when nothing is persisted, e.g. a restricted user)
    """
    # An existing row keeps its own project, so the client's value only matters (and is
    # only checked) for a chat that has no row yet.
    if (
        project
        and not FACChatProject.is_owned(project)
        and not frappe.db.exists("FAC Chat Conversation", {"name": session_id, "user": frappe.session.user})
    ):
        frappe.throw(_("Project not found"), frappe.DoesNotExistError)

    migration.nudge()

    try:
        # Parse context if provided as string (for backwards compatibility)
        if isinstance(context, str):
            context = json.loads(context) if context else {}

        # Parse file_urls if provided as string
        if isinstance(file_urls, str):
            file_urls = json.loads(file_urls) if file_urls else []
        if not file_urls:
            file_urls = []
        else:
            file_urls = list(dict.fromkeys(file_urls))  # Deduplicate preserving order

        # Parse attachments if provided as string (for Vision API)
        if isinstance(attachments, str):
            attachments = json.loads(attachments) if attachments else []
        if not attachments:
            attachments = []

        start_turn(
            session_id,
            message,
            context=context,
            include_context=include_context,
            file_urls=file_urls,
            model_id=model_id,
            attachments=attachments,
            system_prompt_addendum=system_prompt_addendum,
            client_type=client_type,
            web_search=web_search,
            thinking_enabled=thinking_enabled,
            reasoning_effort=reasoning_effort,
            client_signals=client_signals,
            client_turn_id=client_turn_id,
            project=project,
            confirm_low_balance=confirm_low_balance,
        )

        return {
            "status": "processing",
            "session_id": session_id,
            "conversation": conversation_row(session_id),
            "message": _("Message is being processed. Response will be streamed via Socket.IO."),
        }

    except RelayUnavailable:
        return _retry_ack()
    # frappe.PermissionError does not subclass ValidationError, so the blanket
    # handler below would mask the ownership refusal as a generic error.
    except frappe.PermissionError:
        raise
    except Exception as e:
        frappe.log_error(title="FACO Agent Error", message=f"Error in send_message: {e!s}")
        frappe.throw(_("Error processing message: {0}").format(str(e)))


@frappe.whitelist(methods=["POST"])
@rate_limit(session_user_or_ip, limit=30, seconds=60)
def retry_turn(
    session_id: str,
    user_message: str,
    client_type: str | None = None,
    web_search: bool | None = None,
    thinking_enabled: bool | None = None,
    reasoning_effort: str | None = None,
    client_turn_id: str | None = None,
) -> dict:
    """Run the latest user message's turn again, from the state before it, in place of its partial.

    A turn that completed (text or blocks) is never re-run, so it is never billed twice, and only
    one Retry per conversation runs at a time. The message's text, stored context, the widget
    page line and the browser-signals sentence are re-sent with the user's saved model. Image
    attachments are not stored, so they are not re-sent; files attached by URL still reach the
    prompt through the conversation addendum. Tools the failed attempt ran run again. Credits for
    the lost partial are not refunded.

    Args:
            session_id: Conversation session ID
            user_message: Name of the FAC Chat Message row to retry; must be the latest user row
            client_type, web_search, thinking_enabled, reasoning_effort, client_turn_id: as for
                    send_message

    Returns:
            dict: ``status`` is "processing", "running" (the turn is still live),
            "already_complete" (nothing changed) or "retry" (the worker is restarting)
    """
    _assert_session_owner(session_id)
    from ..settings import can_use_faco

    access_check = can_use_faco()
    if not access_check.get("can_use"):
        frappe.throw(access_check.get("reason", _("Cannot use FACO")))

    user_row = _latest_user_row(session_id)
    if not user_row or user_row.name != user_message:
        frappe.throw(_("Only the latest message can be retried"))

    # From the running check to the new turn's starting entry, one Retry at a time: two tabs
    # retrying together must not both run the turn.
    lock = _session_lock(f"fac_retry_lock:{session_id}")
    if not lock.acquire():
        return {"status": "running"}
    try:
        return _retry_locked(
            session_id,
            user_row,
            client_type=client_type,
            web_search=web_search,
            thinking_enabled=thinking_enabled,
            reasoning_effort=reasoning_effort,
            client_turn_id=client_turn_id,
        )
    finally:
        lock.release()


def _retry_locked(session_id: str, user_row, **launch) -> dict:
    entry = live_turn.get(session_id)
    if entry:
        if not live_turn.is_stale(entry):
            return {"status": "running"}
        live_turn.mark_turn_interrupted(session_id)

    answers = frappe.get_all(
        "FAC Chat Message",
        filters={"session_id": session_id, "role": "assistant", "creation": [">", user_row.creation]},
        fields=["name", "content", "blocks", "errored", "aborted"],
    )
    # Text or blocks: a turn that only ran tools is as finished as one that answered in words.
    if any(not a.errored and not a.aborted and _has_answer(a) for a in answers):
        return {"status": "already_complete"}

    job = _relay_in_job(in_process=False, restricted=False)
    if not job and relay_shutdown.is_draining():
        return _retry_ack()

    from frappe_assistant_core.chat.doctype.fac_chat_conversation.fac_chat_conversation import (
        FACChatConversation,
    )
    from frappe_assistant_core.chat.doctype.fac_chat_session_state.fac_chat_session_state import (
        FACChatSessionState,
    )

    # The partial is replaced, not appended to.
    for answer in answers:
        frappe.delete_doc("FAC Chat Message", answer.name, ignore_permissions=True)
        FACChatConversation.untouch(session_id)

    restored, session_state = FACChatSessionState.restore_pre_turn(session_id, user_row.name)
    if not restored:
        frappe.throw(_("This turn can no longer be retried"))

    addendum = _stored_turn_addendum(session_id, False, None, user_row)
    _open_turn(session_id, launch["client_turn_id"])
    try:
        _launch_turn(
            session_id,
            user_row.content,
            user_row.content,
            _stored_context(user_row),
            user_row.name,
            session_state,
            False,
            system_prompt_addendum=addendum,
            job=job,
            **launch,
        )
    except RelayUnavailable:
        return _retry_ack()
    return {"status": "processing", "session_id": session_id}


RETRY_LOCK_SECONDS = 60


class _session_lock:
    """A short site-scoped Redis lock; released only by its holder."""

    def __init__(self, name: str):
        self.key = frappe.cache().make_key(name)
        self.token = frappe.generate_hash(length=16)

    def acquire(self) -> bool:
        # nosemgrep: frappe-cache-breaks-multitenancy — the key is site-prefixed (make_key); set_value has no NX
        return bool(frappe.cache().set(self.key, self.token, nx=True, ex=RETRY_LOCK_SECONDS))

    def release(self) -> None:
        # nosemgrep: frappe-cache-breaks-multitenancy — the key is site-prefixed (make_key)
        if frappe.cache().get(self.key) == self.token.encode():
            frappe.cache().delete(self.key)


def _has_answer(row) -> bool:
    if (row.content or "").strip():
        return True
    try:
        blocks = json.loads(row.blocks) if isinstance(row.blocks, str) else row.blocks
    except ValueError:
        # Unreadable blocks are still something the turn produced: never run it twice.
        return bool(row.blocks)
    return bool(blocks)


def _stored_page_addendum(row) -> str:
    """The prompt section for the page the message was sent from, or ""."""
    if row.context_type != "Page" or not row.context_url:
        return ""
    if row.context_doctype == FAC_PAGE:
        return render_page_context({"type": "fac_page", "name": row.context_name})
    return render_page_context({"type": "app_page", "path": row.context_url})


_USER_ROW_FIELDS = (
    "name",
    "content",
    "creation",
    "context_type",
    "context_doctype",
    "context_name",
    "context_url",
)


def _latest_user_row(session_id: str, before=None) -> frappe._dict | None:
    """The session's latest user row, or its latest one created before ``before``."""
    filters = {"session_id": session_id, "role": "user"}
    if before:
        filters["creation"] = ["<", before]
    fields = list(_USER_ROW_FIELDS)
    # Read only once migrate has added the column; until then no row has signals to re-send.
    if frappe.db.has_column("FAC Chat Message", "client_signals"):
        fields.append("client_signals")
    rows = frappe.get_all(
        "FAC Chat Message", filters=filters, fields=fields, order_by="creation desc", limit=1
    )
    return rows[0] if rows else None


def _turn_user_row(session_id: str, message_id: str | None) -> frappe._dict | None:
    """The user row of the turn ``message_id`` answers: the latest one before its assistant row.

    With no persisted assistant row (a resume while the paused turn still streams, or no id)
    the turn is the open one, so its row is the latest.
    """
    answered = (
        frappe.db.get_value(
            "FAC Chat Message",
            {"session_id": session_id, "role": "assistant", "message_id": message_id},
            "creation",
        )
        if message_id
        else None
    )
    return _latest_user_row(session_id, before=answered)


def _stored_context(row) -> dict | None:
    """The page context the message was sent with, as FAC Chat Message stores it."""
    if not row.context_type:
        return None
    return {
        "type": row.context_type,
        "doctype": row.context_doctype,
        "name": row.context_name,
        "url": row.context_url,
    }


def _paused_message_id(session_id: str) -> str | None:
    """The row a resume continues when the client could not name it.

    While the paused turn still streams (AR sends the resume's stream_start
    before it waits on the session lock) its card is not persisted yet, so the
    live-turn entry is the one that knows the row. Read it before
    ``_mark_turn_started`` replaces the entry with the resume's. Otherwise only
    the caller's latest assistant row qualifies, and only while it is still the
    open turn (``_is_open_turn``): an older pending card behind a newer question
    belongs to a pause AR already let go.
    """
    try:
        entry = live_turn.get(session_id) or {}
    except Exception:
        entry = {}
    if entry.get("message_id"):
        return entry["message_id"]

    rows = frappe.get_all(
        "FAC Chat Message",
        filters={"session_id": session_id, "role": "assistant", "user": frappe.session.user},
        fields=["message_id", "blocks", "aborted", "creation"],
        order_by="creation desc",
        limit_page_length=1,
    )
    if not rows or not rows[0].message_id:
        return None
    row = rows[0]
    try:
        blocks = json.loads(row.blocks) if isinstance(row.blocks, str) else row.blocks
    except ValueError:
        return None
    blocks = [b for b in blocks or [] if isinstance(b, dict)]
    return row.message_id if _is_open_turn(blocks, row.aborted, session_id, row.creation) else None


@frappe.whitelist(methods=["POST"])
@rate_limit(session_user_or_ip, limit=30, seconds=60)
def resume_interrupt(
    session_id: str,
    interrupt_response: str,
    client_type: str | None = None,
    message_id: str | None = None,
    model_id: str | None = None,
    web_search: bool | None = None,
    thinking_enabled: bool | None = None,
    reasoning_effort: str | None = None,
    client_turn_id: str | None = None,
    project: str | None = None,
) -> dict:
    """
    Resume a HITL-interrupted agent stream with the user's approval/rejection.

    Called after the frontend receives an ``approval_required`` event
    and the user clicks Approve / Reject / Trust.

    Args:
            session_id: Conversation session ID (same session that was interrupted)
            interrupt_response: JSON array of responses.
                    Each: {"interruptId": str, "response": "approve"|"rejected"|"trust"|"session"}
            client_type: Optional client type (widget/spa/mobile/api); omitted is "api"
            model_id: Model the interrupted turn was sent with, carried so the
                    resume finishes on it. Sent only for an explicit user choice —
                    in auto mode it is omitted, never the literal "auto", because
                    the resume path skips classification and would hand AR a model
                    name that does not exist. None reaches AR as absence.
            web_search: Composer toggle for the conversation being resumed. Same
                    None-vs-explicit semantics and ``_flag`` coercion as
                    send_message — a resume that omits it reaches AR as absence,
                    which AR reads as "search available".
            thinking_enabled: Composer toggle for AR extended thinking, same rules.
            reasoning_effort (str): Composer thinking level — off/low/medium/high/xhigh/max. When valid it also sets thinking_enabled, so an AR that predates levels still honours on/off.
            client_turn_id: The client's id for this request. A Stop
                    (cancel_stream) that already names it is kept by this accept.
            project: The caller's project, for a chat with no conversation row (a user under
                    processing restriction); ignored once the row exists.

    Returns:
            dict: Acknowledgment that resume processing has started
    """
    try:
        # Parse interrupt_response
        if isinstance(interrupt_response, str):
            interrupt_response = json.loads(interrupt_response) if interrupt_response else []

        if not interrupt_response:
            frappe.throw(_("interrupt_response is required"))

        _assert_session_owner(session_id)

        # Check access
        from ..settings import can_use_faco

        access_check = can_use_faco()
        if not access_check.get("can_use"):
            frappe.throw(access_check.get("reason", _("Cannot use FACO")))

        # A Stop raised before this point belongs to an earlier turn, unless it
        # names this request (cancel.clear).
        clear_cancel(session_id, keep_turn=client_turn_id)

        effective_client_type = _effective_client_type(client_type)

        # Zero-retention: load the client-held session blob to round-trip on
        # resume. Skipped for GDPR-restricted users (FACO-M15) — same rule as
        # send_message: never load or store their state.
        restricted = _is_processing_restricted(frappe.session.user)
        from frappe_assistant_core.chat.doctype.fac_chat_session_state.fac_chat_session_state import (
            FACChatSessionState,
        )

        session_state = None if restricted else FACChatSessionState.load_wire(session_id)

        # Resume in background via bounded pool (FACO-H14) — same relay
        # pattern as send_message.
        effort = _effort(reasoning_effort)
        if effort is not None:
            thinking_enabled = effort != "off"

        # A client whose list was rebuilt can lose the paused row's id; without it
        # AR mints a new one and the decision lands on the wrong row.
        message_id = message_id or _paused_message_id(session_id)

        _start_relay(
            RelayStart(session_id, restricted, message_id=message_id, client_turn=client_turn_id),
            _relay_ar_interrupt_resume,
            session_id,
            interrupt_response,
            frappe.session.user,
            frappe.local.site,
            effective_client_type,
            message_id,
            session_state,
            restricted,
            # The turn the user approved was sent with these; the resume is the
            # same turn continuing, so it has to carry them too.
            model_id=model_id,
            system_prompt_addendum=_resumed_turn_addendum(session_id, restricted, project, message_id),
            context=_with_project_context(None, session_id, project),
            web_search=_flag(web_search) if web_search is not None else None,
            thinking_enabled=_flag(thinking_enabled) if thinking_enabled is not None else None,
            reasoning_effort=effort,
        )

        return {
            "status": "processing",
            "session_id": session_id,
            "message": _("Resuming agent with approval response."),
        }

    except RelayUnavailable:
        return _retry_ack()
    # frappe.PermissionError does not subclass ValidationError, so the blanket
    # handler below would mask the ownership refusal as a generic error.
    except frappe.PermissionError:
        raise
    except Exception as e:
        frappe.log_error(title="FACO Agent Error", message=f"Error in resume_interrupt: {e!s}")
        frappe.throw(_("Error resuming interrupt: {0}").format(str(e)))


@frappe.whitelist(methods=["POST"])
@rate_limit(session_user_or_ip, limit=30, seconds=60)
def continue_response(
    session_id: str,
    message_id: str,
    client_type: str | None = None,
    web_search: bool | None = None,
    thinking_enabled: bool | None = None,
    reasoning_effort: str | None = None,
    client_turn_id: str | None = None,
    project: str | None = None,
) -> dict:
    """
    Continue a previously truncated assistant response (max_tokens stop).

    Called after the frontend receives a ``stream_complete`` event with
    ``truncated: true`` and the user clicks Continue. No new user message
    is sent — AR is asked to resume generation from ``message_id``, and
    the relay appends the continuation onto the same FACO Message row.

    Args:
            session_id: Conversation session ID (same session that was truncated)
            message_id: The AR message ID of the truncated assistant turn to continue
            client_type: Optional client type (widget/spa/mobile/api); omitted is "api"
            web_search: Composer toggle for the conversation being continued. Same
                    None-vs-explicit semantics and ``_flag`` coercion as send_message.
            thinking_enabled: Composer toggle for AR extended thinking, same rules.
            reasoning_effort (str): Composer thinking level — off/low/medium/high/xhigh/max. When valid it also sets thinking_enabled, so an AR that predates levels still honours on/off.
            client_turn_id: The client's id for this request. A Stop
                    (cancel_stream) that already names it is kept by this accept.
            project: The caller's project, for a chat with no conversation row (a user under
                    processing restriction); ignored once the row exists.

    Returns:
            dict: Acknowledgment that continuation processing has started
    """
    try:
        if not message_id:
            frappe.throw(_("message_id is required"))

        _assert_session_owner(session_id)

        # Check access
        from ..settings import can_use_faco

        access_check = can_use_faco()
        if not access_check.get("can_use"):
            frappe.throw(access_check.get("reason", _("Cannot use FACO")))

        # A Stop raised before this point belongs to an earlier turn, unless it
        # names this request (cancel.clear).
        clear_cancel(session_id, keep_turn=client_turn_id)

        effective_client_type = _effective_client_type(client_type)

        # Zero-retention: load the client-held session blob to round-trip on
        # continue. Skipped for GDPR-restricted users (FACO-M15) — same rule
        # as send_message / resume_interrupt: never load or store their state.
        restricted = _is_processing_restricted(frappe.session.user)
        from frappe_assistant_core.chat.doctype.fac_chat_session_state.fac_chat_session_state import (
            FACChatSessionState,
        )

        session_state = None if restricted else FACChatSessionState.load_wire(session_id)

        # Continue in background via bounded pool (FACO-H14) — reuses the
        # normal stream relay; continue_from_message_id tells it to skip
        # pushing a user message and ask AR to resume from message_id.
        effort = _effort(reasoning_effort)
        if effort is not None:
            thinking_enabled = effort != "off"

        _start_relay(
            RelayStart(session_id, restricted, message_id=message_id, client_turn=client_turn_id),
            _relay_ar_stream,
            session_id,
            full_prompt=None,
            original_message=None,
            context=_with_project_context(None, session_id, project),
            message_name=None,
            user=frappe.session.user,
            site=frappe.local.site,
            client_type=effective_client_type,
            session_state=session_state,
            restricted=restricted,
            continue_from_message_id=message_id,
            system_prompt_addendum=_resumed_turn_addendum(session_id, restricted, project, message_id),
            # A continuation is the same turn finishing; it must run under the
            # same toggles, not fall back to AR's absence defaults.
            web_search=_flag(web_search) if web_search is not None else None,
            thinking_enabled=_flag(thinking_enabled) if thinking_enabled is not None else None,
            reasoning_effort=effort,
        )

        return {
            "status": "processing",
            "session_id": session_id,
            "message": _("Continuing truncated response."),
        }

    except RelayUnavailable:
        return _retry_ack()
    # frappe.PermissionError does not subclass ValidationError, so the blanket
    # handler below would mask the ownership refusal as a generic error.
    except frappe.PermissionError:
        raise
    except Exception as e:
        frappe.log_error(title="FACO Agent Error", message=f"Error in continue_response: {e!s}")
        frappe.throw(_("Error continuing response: {0}").format(str(e)))
