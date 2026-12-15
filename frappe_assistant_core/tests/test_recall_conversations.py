# Frappe Assistant Core - recall_conversations tool tests
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""recall_conversations finds and opens the session user's own chats, and nobody else's.

Asked to "get the conversations we had today and summarise them", FACO had no tool for it. The
generic document tools read the same records, but show a System Manager every user's chats.
"""

from unittest.mock import patch

import frappe
from frappe.utils import add_days, nowdate

from frappe_assistant_core.chat.api.chat.sessions import archive_session
from frappe_assistant_core.chat.doctype.fac_chat_message.fac_chat_message import FACChatMessage
from frappe_assistant_core.chat.tests.test_chat_projects_api import OTHER_USER, ensure_user, make_project
from frappe_assistant_core.plugins.faco.tools import recall_conversations
from frappe_assistant_core.plugins.faco.tools.recall_conversations import RecallConversations
from frappe_assistant_core.tests.base_test import BaseAssistantTest
from frappe_assistant_core.utils.plugin_manager import get_plugin_manager
from frappe_assistant_core.utils.tool_category_detector import READ_ONLY_TOOLS

PREFIX = "test-past-chats-"


class TestRecallConversations(BaseAssistantTest):
    def setUp(self):
        super().setUp()
        ensure_user(OTHER_USER)
        # nosemgrep: frappe-setuser — test bootstrap; runs in an isolated transaction
        frappe.set_user("Administrator")
        self.word = f"zebra{frappe.generate_hash(length=8)}"

    def _say(self, chat: str, role: str, text: str, user="Administrator", days_ago=0, **llm) -> str:
        """One message as FAC Chat saves it, so the conversation row is kept by its own hook."""
        # nosemgrep: frappe-setuser — test bootstrap; runs in an isolated transaction
        frappe.set_user(user)
        msg = FACChatMessage.create_message(PREFIX + chat, role, text, **llm)
        # nosemgrep: frappe-setuser — test bootstrap; runs in an isolated transaction
        frappe.set_user("Administrator")
        if days_ago:
            # A message keeps the moment it was sent; a chat from another day has older ones.
            when = f"{add_days(nowdate(), -days_ago)} 10:00:00"
            frappe.db.set_value("FAC Chat Message", msg.name, "timestamp", when)
            frappe.db.set_value("FAC Chat Conversation", PREFIX + chat, "last_activity", when)
        return PREFIX + chat

    def _run(self, **arguments) -> dict:
        return RecallConversations().execute(arguments)

    def _ids(self, **arguments) -> list[str]:
        result = self._run(**arguments)
        self.assertTrue(result["success"], result)
        return [c["chat_id"] for c in result["chats"]]

    def test_lists_the_users_chats_newest_first(self):
        old = self._say("old", "user", f"{self.word} one", days_ago=2)
        new = self._say("new", "user", f"{self.word} two")

        result = self._run(search=self.word)

        self.assertEqual([c["chat_id"] for c in result["chats"]], [new, old])
        self.assertEqual(result["chats"][0]["title"], f"{self.word} two")
        self.assertEqual(result["chats"][0]["url"], f"/copilot/chat/{new}")
        self.assertFalse(result["has_more"])

    def test_dates_pick_chats_with_a_message_on_those_days(self):
        self._say("before", "user", f"{self.word} before", days_ago=9)
        # Used on day 5 and again today: it is a chat of day 5 although its last activity is today.
        both = self._say("both", "user", f"{self.word} asked", days_ago=5)
        self._say("both", "user", "and again")
        today = self._say("today", "user", f"{self.word} today")

        day = add_days(nowdate(), -5)
        self.assertEqual(self._ids(search=self.word, from_date=day, to_date=day), [both])
        self.assertEqual(set(self._ids(search=self.word, from_date=nowdate())), {both, today})

    def test_search_finds_message_text_not_only_titles(self):
        chat = self._say("text", "user", "Hello")
        self._say("text", "assistant", f"The {self.word} item is below its reorder level")

        self.assertEqual(self._ids(search=self.word), [chat])

    def test_search_matches_words_not_the_exact_phrase(self):
        chat = self._say("words", "user", f"Send a {self.word} reminder for the overdue invoice")
        self._say("words", "assistant", "Drafted for Grant Plastics")
        self._say("half", "user", f"A {self.word} reminder")

        # Another order, a plural, punctuation, and words from two different messages.
        self.assertEqual(self._ids(search=f"overdue invoices, {self.word} reminders"), [chat])
        self.assertEqual(self._ids(search=f"plastics {self.word}"), [chat])

    def test_a_system_manager_never_sees_another_users_chat(self):
        theirs = self._say("theirs", "user", f"{self.word} my salary", user=OTHER_USER)
        self.assertIn("System Manager", frappe.get_roles("Administrator"))

        # Each filter narrows to the user in its own query, so the bare list is checked as well.
        self.assertNotIn(theirs, self._ids(limit=50))
        self.assertEqual(self._ids(search=self.word), [])
        self.assertNotIn(theirs, self._ids(from_date=nowdate(), limit=50))
        opened = self._run(chat_id=theirs)
        missing = self._run(chat_id=PREFIX + "missing")
        self.assertFalse(opened["success"])
        self.assertNotIn(self.word, frappe.as_json(opened))
        # The same words for both, so an id does not tell whether someone else's chat exists.
        self.assertEqual(
            opened["error"].replace(theirs, "ID"), missing["error"].replace(PREFIX + "missing", "ID")
        )

    def test_archived_chats_only_when_asked_for(self):
        chat = self._say("archived", "user", f"{self.word} done")
        archive_session(chat)

        self.assertNotIn(chat, self._ids(limit=50))
        self.assertEqual(self._ids(search=self.word), [])
        result = self._run(search=self.word, include_archived=True)
        self.assertEqual([(c["chat_id"], c["archived"]) for c in result["chats"]], [(chat, True)])

    def test_the_chat_asking_is_left_out(self):
        chat = self._say("asking", "user", f"{self.word} summarise today's chats")
        # fac_endpoint puts FAC Cloud's X-AR-Session-Id header here for the request.
        with patch.object(frappe.local, "ar_session_id", chat, create=True):
            self.assertEqual(self._ids(search=self.word), [])

    def test_paging_the_list_reaches_every_chat(self):
        chats = {self._say(f"p{i}", "user", f"{self.word} {i}") for i in range(3)}

        first = self._run(search=self.word, limit=2)
        self.assertEqual((len(first["chats"]), first["has_more"], first["next_offset"]), (2, True, 2))
        rest = self._run(search=self.word, limit=2, offset=first["next_offset"])
        self.assertFalse(rest["has_more"])
        self.assertEqual({c["chat_id"] for c in first["chats"] + rest["chats"]}, chats)

    def test_a_chat_names_its_project(self):
        project = make_project("Administrator", "Q3 Close")
        FACChatMessage.create_message(PREFIX + "proj", "user", self.word, project=project)

        self.assertEqual(self._run(search=self.word)["chats"][0]["project"], "Q3 Close")

    def test_opening_a_chat_gives_its_messages_in_order(self):
        chat = self._say("open", "user", "Create two items")
        calls = frappe.as_json([{"name": "create_document"}, {"name": "create_document"}, {"name": None}])
        self._say("open", "assistant", "Both items exist now", llm_metadata={"tool_calls": calls})

        result = self._run(chat_id=chat)

        self.assertTrue(result["success"], result)
        text = result["transcript"]
        self.assertIn("<prior_conversation>", text)
        self.assertLess(text.index("Create two items"), text.index("Both items exist now"))
        self.assertIn("create_document ×2", text)
        self.assertEqual(result["chat"]["title"], "Create two items")
        self.assertFalse(result["has_more"])

    def test_dates_narrow_the_messages_of_an_opened_chat(self):
        chat = self._say("days", "user", "Old question", days_ago=3)
        self._say("days", "user", "New question")

        text = self._run(chat_id=chat, from_date=nowdate())["transcript"]

        self.assertIn("New question", text)
        self.assertNotIn("Old question", text)

    def test_a_long_chat_is_read_in_parts_without_losing_a_message(self):
        for i in range(6):
            chat = self._say("long", "user", f"marker-{i} " + "x" * 300)

        seen, offset = "", 0
        with patch.object(recall_conversations, "TRANSCRIPT_LIMIT", 700):
            for _part in range(10):
                result = self._run(chat_id=chat, offset=offset)
                self.assertLess(len(result["transcript"]), 1500)
                seen += result["transcript"]
                if not result["has_more"]:
                    break
                offset = result["next_offset"]

        self.assertEqual([seen.count(f"marker-{i} ") for i in range(6)], [1] * 6)

    def test_one_huge_message_is_cut_and_says_so(self):
        chat = self._say("huge", "user", "y" * (recall_conversations.MESSAGE_LIMIT * 3))

        result = self._run(chat_id=chat)

        self.assertLess(len(result["transcript"]), recall_conversations.MESSAGE_LIMIT + 1000)
        self.assertIn("message cut", result["transcript"])

    def test_bad_input_is_refused_in_words(self):
        for arguments in (
            {"from_date": "last tuesday"},
            {"from_date": "2026-12-15", "to_date": "2026-12-01"},
            {"search": "x"},
        ):
            result = self._run(**arguments)
            self.assertFalse(result["success"], arguments)
            self.assertTrue(result["error"])

    def test_the_audit_log_keeps_the_call_but_not_the_chat(self):
        chat = self._say("audit", "user", f"{self.word} secret plan")

        self.assertTrue(RecallConversations()._safe_execute({"chat_id": chat})["success"])
        self.assertTrue(RecallConversations()._safe_execute({"search": "secret plan"})["success"])

        rows = frappe.get_all(
            "Assistant Audit Log", filters={"tool_name": "recall_conversations"}, fields=["*"], limit=2
        )
        self.assertEqual(len(rows), 2)
        self.assertNotIn(self.word, frappe.as_json(rows))

    def test_it_is_registered_read_only_and_for_fac_cloud_alone(self):
        self.assertIn("recall_conversations", READ_ONLY_TOOLS)
        self.assertIn("recall_conversations", get_plugin_manager().get_declared_fac_cloud_only_tools())
