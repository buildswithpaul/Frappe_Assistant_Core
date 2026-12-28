# Frappe Assistant Core - Block Builder
# Copyright (C) 2025 Paul Clinton
#
# This program is proprietary and confidential.

"""
BlockBuilder — Accumulates streaming events and produces a blocks snapshot.

Mirrors the frontend's blockHandlers.js logic on the server side. During
streaming, the FACO relay thread feeds events into BlockBuilder. At
stream_complete, the snapshot is persisted on the FACO Message so the
frontend can render it directly on page refresh — no event reconstruction.

For HITL resume, the builder is initialized with the existing blocks from
the previous stream, its pending interactions are resolved once AR shows it
is running the resumed turn, and new blocks are appended on top.
"""

import copy
import json
import uuid
from datetime import datetime, timezone
from typing import Any

import frappe

from frappe_assistant_core.chat.icon_url import public_icon_url

# Tools whose execution is internal plumbing — rendered as slim indicators,
# not full expandable cards. `delegate` is one: the plan rail shows the
# delegated work; `propose_build_plan` is another: its card shows the plan. Must match the frontend's INTERNAL_TOOLS
# (chat/frontend/src/utils/internalTools.js; the test pins it).
INTERNAL_TOOLS = frozenset(
    {
        "get_skill",
        "workspace_read_file",
        "workspace_write_file",
        "workspace_list_files",
        "workspace_delete_file",
        "ask_user",
        "delegate",
        "propose_build_plan",
    }
)

# Keys AR puts in an approval's reason for a connected app's tool or confirmation; each is copied to
# the interaction block under the same name.
APP_REASON_KEYS = ("app", "app_tool", "required", "ar_kind", "allow_label", "deny_label", "allow_value")

MAX_EMIT_RESULT_CHARS = 8000
# A `delegate` result holds each helper's findings, which the card opens row by row and cannot
# read from a preview. The runtime normally bounds these results well under this.
MAX_EMIT_HELPER_RESULT_CHARS = 64000
_TRUNCATION_SUFFIX = "\n\n…[truncated — full result available on reload]"
# Keys that drive client-side rendering (tool_call block result + generated-document
# footer). Never truncate these — the socket copy must stay renderable.
_STRUCTURAL_RESULT_KEYS = frozenset(
    {
        "success",
        "file_url",
        "file_name",
        "file_size_display",
        "document_type",
        "status",
        "message",
        "error",
    }
)


# What the runtime sends for the tool calls a script made (run_script): assistant_runtime's
# agent/script_steps.py keeps a run to 40 steps and 16,000 characters. The same limits are held
# here, so a runtime that sends more cannot grow a block or a socket frame past them.
MAX_SCRIPT_STEPS = 40
MAX_SCRIPT_STEPS_CHARS = 24000
MAX_SCRIPT_STEP_ERROR_CHARS = 300
_SCRIPT_STEP_KEYS = ("tool_name", "input", "status", "duration_ms", "count", "returned", "result", "error")


def _json_size(value: Any) -> int | None:
    """The length of ``value`` as JSON, or None when JSON has no form for a number in it.

    A non-Latin character counts as one, the way the runtime counts it: counted as an escape it
    is six, and a run of Hindi or Arabic records would read as several times its size.
    """
    try:
        return len(json.dumps(value, ensure_ascii=False, allow_nan=False))
    except (TypeError, ValueError):
        return None


def _bare_script_step(step: dict) -> dict:
    """A step without its preview and arguments: its counts, and the reason if it failed."""
    error = step.get("error")
    return {
        **step,
        "result": None,
        "input": {},
        "error": error[:MAX_SCRIPT_STEP_ERROR_CHARS] if isinstance(error, str) else None,
    }


def clean_script_steps(steps: Any) -> list[dict]:
    """A script's steps as stored on its block and sent to the browser; empty when there are none.

    Anything that is not a list of steps with a tool name is dropped, not raised: the steps are
    for show, and the script's own result still completes the tool call. Steps that are too
    large, or that hold a number JSON has no form for, lose their previews and arguments and
    keep their counts.
    """
    if not isinstance(steps, list):
        return []
    cleaned = [
        {key: step.get(key) for key in _SCRIPT_STEP_KEYS}
        for step in steps[:MAX_SCRIPT_STEPS]
        if isinstance(step, dict) and isinstance(step.get("tool_name"), str)
    ]
    size = _json_size(cleaned)
    if size is None or size > MAX_SCRIPT_STEPS_CHARS:
        cleaned = [_bare_script_step(step) for step in cleaned]
        if _json_size(cleaned) is None:
            return []
    return cleaned


# Suggested replies (#35327): the short answers a reply offered, shown as buttons under it. The
# runtime keeps them to three of 80 characters; the same limits are held here.
SUGGESTED_REPLIES_BLOCK = "suggested_replies"
MAX_SUGGESTED_REPLIES = 3
MAX_SUGGESTED_REPLY_CHARS = 80


def clean_suggested_replies(replies: Any) -> list[str]:
    """The suggested replies to store and show: non-empty, single-line strings, deduplicated,
    within the limits. Anything else is dropped, not raised: the buttons are a convenience."""
    if not isinstance(replies, list):
        return []
    clean: list[str] = []
    for reply in replies:
        if not isinstance(reply, str):
            continue
        text = " ".join(reply.split())
        if text and len(text) <= MAX_SUGGESTED_REPLY_CHARS and text.lower() not in (c.lower() for c in clean):
            clean.append(text)
    return clean[:MAX_SUGGESTED_REPLIES]


def _generate_id(prefix: str = "block") -> str:
    return f"{prefix}-{uuid.uuid4().hex[:10]}"


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _truncate_str(value: str) -> str:
    if len(value) <= MAX_EMIT_RESULT_CHARS:
        return value
    return value[:MAX_EMIT_RESULT_CHARS] + _TRUNCATION_SUFFIX


def truncate_result_for_emit(result: Any, tool_name: str | None = None) -> Any:
    """Bound the size of a tool result BEFORE it is emitted over Socket.IO.

    A large single frame delays the client's engine.io PONG past the ping
    timeout and drops the socket. This caps the emitted copy only — the
    PERSISTED block keeps the full result, so a reload / reconnect re-read
    renders the complete output. Structural keys are preserved verbatim.
    A ``delegate`` result has a larger limit of its own.
    """
    if tool_name == "delegate":
        size = _json_size(result)
        if size is not None and size <= MAX_EMIT_HELPER_RESULT_CHARS:
            return result

    if isinstance(result, str):
        return _truncate_str(result)

    if isinstance(result, dict):
        out = {}
        for key, value in result.items():
            if key in _STRUCTURAL_RESULT_KEYS:
                out[key] = value
            elif isinstance(value, str):
                out[key] = _truncate_str(value)
            else:
                out[key] = value
        return out

    if isinstance(result, list):
        try:
            serialized = json.dumps(result, default=str)
        except (TypeError, ValueError):
            serialized = repr(result)
        if len(serialized) > MAX_EMIT_RESULT_CHARS:
            return {
                "_truncated": True,
                "preview": serialized[:MAX_EMIT_RESULT_CHARS],
                "_note": "full result available on reload",
            }
        return result

    return result


class BlockBuilder:
    """Accumulates streaming events and produces a blocks snapshot."""

    def __init__(self, existing_blocks: list[dict] | None = None):
        """
        Initialize with optional existing blocks for HITL resume.

        Args:
            existing_blocks: Blocks from the previous stream(s). On resume,
                these are loaded from the FACO Message and new blocks are
                appended after resolving pending interactions.
        """
        self.blocks: list[dict] = copy.deepcopy(existing_blocks) if existing_blocks else []
        self._ask_user_tool_ids: set[str] = set()
        self._active_thinking_id: str | None = None

        # Rebuild _ask_user_tool_ids from existing blocks (for resume)
        for block in self.blocks:
            if block.get("type") == "interaction" and block.get("tool_name") == "ask_user":
                self._ask_user_tool_ids.add(block.get("id", ""))

    def add_thinking(self, content: str) -> None:
        """Add or append to a thinking block."""
        if self._active_thinking_id:
            for block in reversed(self.blocks):
                if block.get("id") == self._active_thinking_id:
                    block["content"] = (block.get("content") or "") + content
                    return
        # New thinking block
        block_id = _generate_id("thinking")
        self._active_thinking_id = block_id
        self.blocks.append(
            {
                "type": "thinking",
                "id": block_id,
                "content": content,
                "isExpanded": False,
                "isStreaming": False,
                "startTime": _now_iso(),
            }
        )

    def complete_thinking(self) -> None:
        """Mark the current thinking block as complete."""
        if self._active_thinking_id:
            for block in reversed(self.blocks):
                if block.get("id") == self._active_thinking_id:
                    block["endTime"] = _now_iso()
                    break
            self._active_thinking_id = None

    def add_tool_call_start(self, tool_id: str, tool_name: str, tool_input: dict) -> None:
        """Add a tool call start block."""
        self._close_thinking()

        # ask_user: the approval_required creates the interaction block instead
        if tool_name == "ask_user":
            self._ask_user_tool_ids.add(tool_id)
            return

        self.blocks.append(
            {
                "type": "tool_call",
                "id": tool_id,
                "tool_name": tool_name,
                "input": tool_input or {},
                "status": "running",
                "result": None,
                "isExpanded": False,
                "isInternal": tool_name in INTERNAL_TOOLS,
                "startTime": _now_iso(),
                "endTime": None,
            }
        )

    def add_tool_call_result(
        self,
        tool_id: str,
        result: Any,
        status: str = "success",
        duration_ms: int | None = None,
        tool_name: str | None = None,
    ) -> str | None:
        """Update a tool call block with its result, or set userResponse on an ask_user interaction.

        Returns the call's tool name, from ``tool_name`` or else from its block: a resumed
        stream may send a result without one.
        """
        # ask_user result → set userResponse on the interaction block
        if tool_id in self._ask_user_tool_ids:
            for block in reversed(self.blocks):
                if block.get("type") == "interaction" and block.get("id") == tool_id:
                    block["userResponse"] = _extract_text_result(result)
                    block["status"] = "answered"
                    break
            return tool_name

        # Regular tool result → update the tool_call block
        resolved_tool_name = tool_name
        for block in reversed(self.blocks):
            if block.get("type") == "tool_call" and block.get("id") == tool_id:
                block["status"] = status
                block["result"] = result
                block["endTime"] = _now_iso()
                if duration_ms is not None:
                    block["duration_ms"] = duration_ms
                resolved_tool_name = resolved_tool_name or block.get("tool_name")
                break

        # Side effect: surface PDFs from the generate_document tool in a
        # dedicated footer block. Mirrors blockHandlers.js so the persisted
        # snapshot matches what the live UI renders during streaming.
        if status == "success" and resolved_tool_name == "generate_document":
            self._maybe_attach_generated_document(result)
        return resolved_tool_name

    def set_suggested_replies(self, replies: list[str]) -> None:
        """Put the reply's suggested answers on it (``replies`` cleaned by
        ``clean_suggested_replies``), replacing any earlier set."""
        self.blocks = [b for b in self.blocks if b.get("type") != SUGGESTED_REPLIES_BLOCK]
        if replies:
            self.blocks.append(
                {
                    "type": SUGGESTED_REPLIES_BLOCK,
                    "id": _generate_id(SUGGESTED_REPLIES_BLOCK),
                    "replies": replies,
                }
            )

    def add_script_steps(self, tool_id: str, steps: list[dict], calls: Any = None) -> dict | None:
        """Put the calls a script made on its tool block. ``steps`` has been through
        ``clean_script_steps``; ``calls`` is how many calls the script made in all, which is more
        than the steps when it looped past what is listed. Returns the block, or None when the
        script has none."""
        for block in reversed(self.blocks):
            if block.get("type") == "tool_call" and block.get("id") == tool_id:
                block["steps"] = steps
                if isinstance(calls, int) and not isinstance(calls, bool) and calls > len(steps):
                    block["calls"] = calls
                return block
        return None

    def _maybe_attach_generated_document(self, result: Any) -> None:
        if not isinstance(result, dict):
            return
        if result.get("success") is not True:
            return
        file_url = result.get("file_url")
        if not file_url:
            return
        block = next(
            (b for b in self.blocks if b.get("type") == "generated_documents"),
            None,
        )
        if block is None:
            block = {
                "type": "generated_documents",
                "id": _generate_id("generated_documents"),
                "items": [],
                "timestamp": _now_iso(),
            }
            self.blocks.append(block)
        items: list[dict] = block.setdefault("items", [])
        if any(item.get("file_url") == file_url for item in items):
            return
        items.append(
            {
                "file_url": file_url,
                "file_name": result.get("file_name"),
                "file_size_display": result.get("file_size_display") or "",
                "document_type": "PDF",
            }
        )

    def add_tool_cancelled(self, tool_id: str, message: str = "Cancelled") -> None:
        """Mark a tool call as cancelled.

        Only the tool_call block changes. A rejected tool's approval card
        shares its id and keeps the decision it holds.
        """
        for block in reversed(self.blocks):
            if block.get("type") == "tool_call" and block.get("id") == tool_id:
                block["status"] = "cancelled"
                block["result"] = {"message": message}
                block["endTime"] = _now_iso()
                break

    def add_approval_required(
        self,
        tool_id: str,
        tool_name: str,
        tool_input: dict,
        interrupts: list[dict],
    ) -> None:
        """Add an interaction block for HITL approval or question."""
        self._close_thinking()

        reason = interrupts[0].get("reason", {}) if interrupts else {}
        interaction_type = reason.get("type", "approval")

        block = {
            "type": "interaction",
            "id": tool_id,
            "interactionType": interaction_type,
            "tool_name": tool_name or "",
            "input": tool_input or {},
            "question": reason.get("question") or reason.get("action", ""),
            "options": reason.get("options", []),
            "description": reason.get("description"),
            "interrupts": interrupts,
            "action": reason.get("action") or reason.get("question", ""),
            "status": "pending",
            "isExpanded": False,
            "startTime": _now_iso(),
        }
        # AR's connected-app keys. The live socket path lifts them to the block's top level under
        # these names (blockHandlers.js); the rebuilt block must carry them too.
        block.update({key: reason[key] for key in APP_REASON_KEYS if reason.get(key) is not None})
        app_icon = public_icon_url(reason.get("app_icon"))
        if app_icon is not None:
            block["app_icon"] = app_icon
        self.blocks.append(block)

    def add_text(self, content: str) -> None:
        """Add text content, merging consecutive text into one block."""
        self._close_thinking()
        if not content:
            return

        # Merge with previous text block if it's the last block
        if self.blocks:
            last = self.blocks[-1]
            if last.get("type") == "text":
                last["content"] = (last.get("content") or "") + content
                return

        self.blocks.append(
            {
                "type": "text",
                "id": _generate_id("text"),
                "content": content,
            }
        )

    def add_workflow_created(self, data: dict) -> None:
        """Append a workflow-created action card (an "Open in builder" button).

        Emitted by the chat workflow-builder tools after a Draft workflow is
        created/updated. Each event is a distinct action, so we append rather
        than replace.
        """
        if not data or not data.get("docname"):
            return
        self.blocks.append(
            {
                "type": "workflow_created",
                "id": _generate_id("workflow_created"),
                "workflow_name": data.get("workflow_name"),
                "docname": data.get("docname"),
                "link": data.get("link"),
                "status": data.get("status"),
                "action": data.get("action"),
            }
        )

    def add_changes_made(self, changes: list[dict]) -> None:
        """Join the records the agent created to this message's ``changes_made`` block.

        Goes through the builder, not the row, so the stream-end snapshot keeps it;
        a change already listed (seeded from the row) keeps its ``undone`` flag.
        """
        merge_changes_block(self.blocks, changes)

    def add_sources(self, sources: list[dict]) -> None:
        """Attach (or replace) the RAG citation sources block for this turn.

        Idempotent — a second call with the same session overwrites the first
        so that a HITL resume with a new retrieval doesn't accumulate duplicate
        footers. Empty or falsy ``sources`` removes the block.
        """
        # Remove any existing sources block (last-writer-wins)
        self.blocks = [b for b in self.blocks if b.get("type") != "sources"]
        if not sources:
            return
        self.blocks.append(
            {
                "type": "sources",
                "id": _generate_id("sources"),
                "items": sources,
                "timestamp": _now_iso(),
            }
        )

    def set_plan(self, plan: dict) -> None:
        """Set (replace) the task-plan block. Last-writer-wins on the full plan.

        AR sends the full authoritative plan with each plan event, so we
        replace the existing plan block wholesale — no per-task merge.
        """
        if not plan or not plan.get("tasks"):
            return
        block = {
            "type": "plan",
            "id": plan.get("id") or _generate_id("plan"),
            "status": plan.get("status", "running"),
            "tasks": plan.get("tasks", []),
        }
        for i, existing in enumerate(self.blocks):
            if existing.get("type") == "plan":
                self.blocks[i] = block
                return
        self.blocks.insert(0, block)

    def finalize_sources(self) -> None:
        """Drop the sources block if uncited, otherwise move it to the end.

        Called at stream_complete before persistence. Two jobs:

        1. **Drop-if-uncited.** If the assistant's final text contains no
           ``[N]`` markers, the retrieved sources weren't actually used —
           showing a "Sources" footer would imply grounding that isn't there.
        2. **Reorder-to-end.** The ``sources`` SSE event arrives before the
           first text chunk (per the streaming.py pipeline), so ``add_sources``
           lands the sources block at index 0. The UI renders blocks in
           array order, so without reordering the footer would sit ABOVE
           the answer. Move sources to the end so it reads as a footer.
        """
        import re

        has_sources_block = any(b.get("type") == "sources" for b in self.blocks)
        if not has_sources_block:
            return
        text_content = "".join(b.get("content", "") for b in self.blocks if b.get("type") == "text")
        if not re.search(r"\[\d+\]", text_content):
            self.blocks = [b for b in self.blocks if b.get("type") != "sources"]
            return
        sources_blocks = [b for b in self.blocks if b.get("type") == "sources"]
        other_blocks = [b for b in self.blocks if b.get("type") != "sources"]
        self.blocks = other_blocks + sources_blocks

    def resolve_pending_interactions(self, interrupt_responses: list[dict]) -> None:
        """
        Resolve pending interaction blocks once AR is running a HITL resume.

        Called with the user's interrupt_response array. Each response has:
        {"interruptId": str, "response": "approve"|"rejected"|"trust"|<user_answer>}
        A build plan card approves with {"decision": "approve", "plan_id": str}.
        """
        if not interrupt_responses:
            return

        # Build lookup: interrupt_id → response
        response_map = {}
        for resp in interrupt_responses:
            response_map[resp.get("interruptId", "")] = resp.get("response", "approve")

        for block in self.blocks:
            if block.get("type") != "interaction" or block.get("status") != "pending":
                continue

            # Match by interrupt ID from the block's interrupts array
            block_interrupts = block.get("interrupts", [])
            for interrupt in block_interrupts:
                interrupt_id = interrupt.get("id", "")
                if interrupt_id in response_map:
                    user_response = response_map[interrupt_id]
                    reason = interrupt.get("reason", {})
                    interaction_type = reason.get("type", "approval")

                    if interaction_type == "approval":
                        if user_response in ("approve", "trust", "session"):
                            block["status"] = "approved"
                        else:
                            block["status"] = "rejected"
                    elif interaction_type == "build_plan" and _is_plan_approval(user_response):
                        block["status"] = "approved"
                    else:
                        # Question types — store the user's answer
                        block["status"] = "answered"
                        block["userResponse"] = user_response
                    break

    def settle_pending_interactions(self, status: str) -> bool:
        """Close every still-pending interaction with ``status`` (e.g. ``expired``).

        For a pause AR reports gone: nothing can answer its cards any more.
        Returns True when a block changed.
        """
        changed = False
        for block in self.blocks:
            if block.get("type") == "interaction" and block.get("status") == "pending":
                block["status"] = status
                block["endTime"] = _now_iso()
                changed = True
        return changed

    def snapshot(self) -> list[dict]:
        """Return a deep copy of the blocks array for persistence."""
        return copy.deepcopy(self.blocks)

    @property
    def active_thinking_id(self) -> str | None:
        """Id of the thinking block still open, so a joining client can keep appending to it."""
        return self._active_thinking_id

    def _close_thinking(self) -> None:
        """Close any active thinking block."""
        if self._active_thinking_id:
            self.complete_thinking()


def _is_plan_approval(response: Any) -> bool:
    """The build plan card approves with an object; typed feedback is a plain answer."""
    return isinstance(response, dict) and response.get("decision") == "approve"


def _extract_text_result(result: Any) -> str | None:
    """Extract displayable text from a tool result."""
    if result is None:
        return None
    if isinstance(result, str):
        return result
    if isinstance(result, list):
        # Strands format: [{"text": "..."}, ...]
        texts = []
        for item in result:
            if isinstance(item, dict) and "text" in item:
                texts.append(item["text"])
        return ", ".join(texts) if texts else str(result)
    return str(result)


CHANGES_BLOCK = "changes_made"


def _read_message_blocks(message: str) -> list[dict]:
    raw = frappe.db.get_value("FAC Chat Message", message, "blocks")
    try:
        blocks = json.loads(raw) if raw else []
    except (ValueError, TypeError):
        return []
    return blocks if isinstance(blocks, list) else []


def _write_message_blocks(message: str, blocks: list[dict]) -> None:
    frappe.db.set_value("FAC Chat Message", message, "blocks", json.dumps(blocks))


# The changes a block may list: a record the chat created, which Undo deletes, and a record it
# updated in auto-approve mode, which has no Undo (the earlier values are not kept).
_CHANGE_KINDS = {"create": "delete", "update": None}


def normalise_changes(changes: Any) -> list[dict]:
    """The changes AR reported that are safe to list and to offer Undo for.

    AR's payload is untrusted input to the block that gates ``undo_change``'s deletes. Only
    entries with a non-empty string doctype and name survive, with an action/undo pair of
    ``_CHANGE_KINDS``; an entry naming any other action or undo is dropped. Only doctype,
    name, action and undo are kept (the block adds ``undone``).
    """
    if not isinstance(changes, list):
        return []
    clean = []
    for change in changes:
        if not isinstance(change, dict):
            continue
        doctype, name = change.get("doctype"), change.get("name")
        if not (isinstance(doctype, str) and doctype and isinstance(name, str) and name):
            continue
        action = change.get("action", "create")
        if action not in _CHANGE_KINDS or change.get("undo", "delete") != _CHANGE_KINDS[action]:
            continue
        clean.append({"doctype": doctype, "name": name, "action": action, "undo": _CHANGE_KINDS[action]})
    return clean


def merge_changes_block(blocks: list[dict], changes: Any) -> None:
    """Join ``changes`` to the ``changes_made`` block in ``blocks`` (made if absent), in place.

    Normalises first, then deduplicates on (doctype, name); a change already listed keeps its
    ``undone`` flag. Adds no block when nothing valid remains.
    """
    changes = normalise_changes(changes)
    block = next((b for b in blocks if b.get("type") == CHANGES_BLOCK), None)
    if block is None:
        if not changes:
            return
        block = {"type": CHANGES_BLOCK, "id": _generate_id(CHANGES_BLOCK), "changes": []}
        blocks.append(block)
    known = {(c.get("doctype"), c.get("name")) for c in block["changes"]}
    for change in changes:
        key = (change["doctype"], change["name"])
        if key in known:
            continue
        known.add(key)
        block["changes"].append({**change, "undone": False})


def add_changes_made(message: str, changes: list[dict]) -> None:
    """Record the records a chat turn created, so the SPA can offer Undo.

    ``message`` is the FAC Chat Message row name. A message carries one
    ``changes_made`` block: later changes join it, deduplicated on (doctype, name).
    """
    blocks = _read_message_blocks(message)
    merge_changes_block(blocks, changes)
    _write_message_blocks(message, blocks)


def find_open_change(message: str, doctype: str, name: str) -> dict | None:
    """The not-yet-undone change listed for (doctype, name) in the message's block, if any."""
    for block in _read_message_blocks(message):
        if block.get("type") != CHANGES_BLOCK:
            continue
        for change in block.get("changes", []):
            if (
                change.get("doctype") == doctype
                and change.get("name") == name
                and not change.get("undone")
                # Only a record the chat created can be undone: Undo deletes it.
                and change.get("undo") == "delete"
            ):
                return change
    return None


def mark_change_undone(message: str, doctype: str, name: str) -> None:
    """Flag the listed change as undone so a second Undo is refused."""
    blocks = _read_message_blocks(message)
    for block in blocks:
        if block.get("type") != CHANGES_BLOCK:
            continue
        for change in block.get("changes", []):
            if change.get("doctype") == doctype and change.get("name") == name:
                change["undone"] = True
    _write_message_blocks(message, blocks)
