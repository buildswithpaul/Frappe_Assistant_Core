# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
#
# This program is free software: you can redistribute it and/or modify
# it under the terms of the GNU Affero General Public License as published by
# the Free Software Foundation, either version 3 of the License, or
# (at your option) any later version.
#
# This program is distributed in the hope that it will be useful,
# but WITHOUT ANY WARRANTY; without even the implied warranty of
# MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
# GNU Affero General Public License for more details.
#
# You should have received a copy of the GNU Affero General Public License
# along with this program.  If not, see <https://www.gnu.org/licenses/>.


"""
Recall Conversations Tool — lets FACO find and read the user's own earlier FAC Chat conversations.

The generic document tools read the same records, but a System Manager sees every user's chats
through them. Every query here is limited to the session user, whatever their roles.
"""

import json
import string
from collections import Counter
from typing import Any

import frappe
from frappe import _
from frappe.utils import add_days, getdate

from frappe_assistant_core.chat.api._untrusted import wrap_untrusted
from frappe_assistant_core.chat.api.chat.sessions import (
    SEARCH_MIN_LENGTH,
    _like_pattern,
    _search_session_ids,
)
from frappe_assistant_core.core.base_tool import BaseTool

LIST_MAX = 50
LIST_DEFAULT = 20
MESSAGES_READ = 100
MESSAGE_LIMIT = 4000
TRANSCRIPT_LIMIT = 24000
# Each word is a scan of the user's messages.
SEARCH_WORDS_MAX = 6


class RecallConversations(BaseTool):
    """Lists or searches the user's past chats, or opens one."""

    def __init__(self):
        super().__init__()
        self.name = "recall_conversations"
        self.description = (
            "Find and read the user's own earlier chats with you, e.g. to summarise today's chats or "
            "carry on from last week's. Without chat_id it lists chats, newest first, by date or by "
            "text; with chat_id it returns that chat's messages. The list has titles only, so open "
            "each chat before summarising it."
        )
        self.source_app = "frappe_assistant_core"
        self.category = "Chat"
        self.requires_permission = None
        self.inputSchema = {
            "type": "object",
            "properties": {
                "chat_id": {"type": "string", "description": "Open this chat, as named by the list"},
                "search": {
                    "type": "string",
                    "description": "Keywords. Finds chats that hold all of them, in any order",
                },
                "from_date": {
                    "type": "string",
                    "description": "YYYY-MM-DD. Only chats, or messages of the opened chat, from this day on",
                },
                "to_date": {"type": "string", "description": "YYYY-MM-DD. Up to and including this day"},
                "include_archived": {"type": "boolean", "default": False},
                "limit": {
                    "type": "integer",
                    "minimum": 1,
                    "maximum": LIST_MAX,
                    "default": LIST_DEFAULT,
                    "description": "Chats to list",
                },
                "offset": {
                    "type": "integer",
                    "minimum": 0,
                    "default": 0,
                    "description": "next_offset of the previous answer, to read on",
                },
            },
        }

    def execute(self, arguments: dict[str, Any]) -> dict[str, Any]:
        try:
            start, end = self._days(arguments)
        except ValueError as e:
            return {"success": False, "error": str(e)}
        offset = max(int(arguments.get("offset") or 0), 0)
        chat_id = (arguments.get("chat_id") or "").strip()
        if chat_id:
            return self._open(chat_id, start, end, offset)
        return self._list(arguments, start, end, offset)

    @staticmethod
    def _days(arguments: dict[str, Any]) -> tuple:
        """The first moment wanted and the first moment after, each None when not asked for."""
        days = []
        for key in ("from_date", "to_date"):
            value = (arguments.get(key) or "").strip()
            try:
                days.append(getdate(value) if value else None)
            except Exception:
                raise ValueError(_("{0} must be a date like 2026-01-31.").format(key)) from None
        start, last = days
        if start and last and start > last:
            raise ValueError(_("from_date is after to_date."))
        return start, add_days(last, 1) if last else None

    def _list(self, arguments: dict[str, Any], start, end, offset: int) -> dict[str, Any]:
        user = frappe.session.user
        limit = min(max(int(arguments.get("limit") or LIST_DEFAULT), 1), LIST_MAX)
        archived = bool(arguments.get("include_archived"))
        search = (arguments.get("search") or "").strip()
        words = self._words(search)
        if search and not words:
            return {
                "success": False,
                "error": _("Search for a word of at least {0} characters.").format(SEARCH_MIN_LENGTH),
            }

        conv = frappe.qb.DocType("FAC Chat Conversation")
        query = (
            frappe.qb.from_(conv)
            .select(
                conv.name,
                conv.title,
                conv.project,
                conv.started,
                conv.last_activity,
                conv.message_count,
                conv.is_archived,
            )
            .where(conv.user == user)
            .orderby(conv.last_activity, order=frappe.qb.desc)
            .orderby(conv.name, order=frappe.qb.desc)
        )
        if not archived:
            query = query.where(conv.is_archived == 0)
        current = getattr(frappe.local, "ar_session_id", None)
        if current:
            query = query.where(conv.name != current)
        if words:
            found = self._holding_all(words, user, (0, 1) if archived else (0,))
            if not found:
                return {"success": True, "chats": [], "has_more": False}
            query = query.where(conv.name.isin(list(found)))
        if start or end:
            msg = frappe.qb.DocType("FAC Chat Message")
            active = frappe.qb.from_(msg).select(msg.session_id).where(msg.user == user)
            if start:
                active = active.where(msg.timestamp >= start)
            if end:
                active = active.where(msg.timestamp < end)
            query = query.where(conv.name.isin(active))

        rows = query.limit(limit + 1).offset(offset).run(as_dict=True)
        projects = self._project_titles(rows, user)
        result = {
            "success": True,
            "chats": [self._row(row, projects) for row in rows[:limit]],
            "has_more": len(rows) > limit,
        }
        if result["has_more"]:
            result["next_offset"] = offset + limit
        return result

    @staticmethod
    def _words(search: str) -> list[str]:
        """The words to look for, without punctuation around them or a plural "s"."""
        words = []
        for word in search.lower().split():
            word = word.strip(string.punctuation)
            if len(word) > 3 and word.endswith("s") and not word.endswith("ss"):
                word = word[:-1]
            if len(word) >= SEARCH_MIN_LENGTH and word not in words:
                words.append(word)
        return words[:SEARCH_WORDS_MAX]

    @staticmethod
    def _holding_all(words: list[str], user: str, states: tuple) -> set[str]:
        """Chats with every word somewhere in them: people rarely repeat their own phrase exactly."""
        found = None
        for word in words:
            pattern = _like_pattern(word)
            holding = {name for state in states for name in _search_session_ids(user, state, None, pattern)}
            found = holding if found is None else found & holding
            if not found:
                break
        return found or set()

    def _open(self, chat_id: str, start, end, offset: int) -> dict[str, Any]:
        user = frappe.session.user
        chat = frappe.db.get_value(
            "FAC Chat Conversation",
            {"name": chat_id, "user": user},
            ["name", "title", "project", "started", "last_activity", "message_count", "is_archived"],
            as_dict=True,
        )
        if not chat:
            return {"success": False, "error": _("The user has no chat {0}.").format(chat_id)}

        filters = [["session_id", "=", chat.name], ["user", "=", user]]
        if start:
            filters.append(["timestamp", ">=", start])
        if end:
            filters.append(["timestamp", "<", end])
        messages = frappe.get_all(
            "FAC Chat Message",
            filters=filters,
            fields=["role", "content", "timestamp", "tool_calls"],
            order_by="idx asc, timestamp asc",
            limit_start=offset,
            limit_page_length=MESSAGES_READ + 1,
        )

        parts, size, read = [], 0, 0
        for message in messages[:MESSAGES_READ]:
            text = self._message_text(message)
            if parts and size + len(text) > TRANSCRIPT_LIMIT:
                break
            read += 1
            if text:
                parts.append(text)
                size += len(text)

        result = {
            "success": True,
            "chat": self._row(chat, self._project_titles([chat], user)),
            "transcript": wrap_untrusted("\n\n".join(parts), kind="prior_conversation").strip(),
            "has_more": read < len(messages),
        }
        if result["has_more"]:
            result["next_offset"] = offset + read
        return result

    @staticmethod
    def _message_text(message: dict) -> str:
        """``[when] USER: text``, with the names of the tools an answer used. Empty for an empty row."""
        text = (message.content or "").strip()
        if len(text) > MESSAGE_LIMIT:
            text = text[:MESSAGE_LIMIT] + " … [message cut]"
        calls = message.tool_calls or []
        if isinstance(calls, str):
            try:
                calls = json.loads(calls)
            except ValueError:
                calls = []
        used = Counter(c["name"] for c in calls or [] if isinstance(c, dict) and c.get("name"))
        if used:
            names = ", ".join(f"{name} ×{n}" if n > 1 else name for name, n in used.items())
            text = f"{text}\n(tools used: {names})".strip()
        if not text:
            return ""
        role = "USER" if message.role == "user" else "ASSISTANT"
        return f"[{str(message.timestamp)[:16]}] {role}: {text}"

    @staticmethod
    def _project_titles(rows: list, user: str) -> dict[str, str]:
        names = list({row.project for row in rows if row.project})
        if not names:
            return {}
        return dict(
            frappe.get_all(
                "FAC Chat Project",
                filters={"name": ["in", names], "user": user},
                fields=["name", "title"],
                as_list=True,
            )
        )

    @staticmethod
    def _row(row: dict, projects: dict[str, str]) -> dict[str, Any]:
        return {
            "chat_id": row.name,
            "title": row.title or _("New conversation"),
            "project": projects.get(row.project),
            "started": str(row.started)[:16],
            "last_activity": str(row.last_activity)[:16],
            "message_count": row.message_count,
            "archived": bool(row.is_archived),
            "url": f"/copilot/chat/{row.name}",
        }

    def log_execution(self, arguments, result, execution_time, status="Success", traceback_str=None):
        """Audit the call without the chats: the log has other readers, and outlives a deleted chat."""
        if result.get("success"):
            answer = result.get("result") or {}
            kept = {"success": True, "has_more": answer.get("has_more")}
            if "chats" in answer:
                kept["chats"] = [chat["chat_id"] for chat in answer["chats"]]
            else:
                kept["chat"] = answer["chat"]["chat_id"]
            result = {**result, "result": kept}
        super().log_execution(arguments, result, execution_time, status, traceback_str)
