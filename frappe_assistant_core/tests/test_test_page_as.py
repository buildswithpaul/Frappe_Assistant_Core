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

"""test_page_as checks who may be tested, then merges the browser's run with the server's log."""

from unittest.mock import patch

import frappe

from frappe_assistant_core.assistant_core.doctype.fac_page.fac_page import PERSONAL, SHARED
from frappe_assistant_core.plugins.faco.tools import browser_bridge
from frappe_assistant_core.plugins.faco.tools.test_page_as import (
    HIDDEN_STEP_NOTE,
    NOTHING_MATCHED_NOTE,
    SILENT_STEP_NOTE,
    TestPageAs,
)
from frappe_assistant_core.tests.base_test import BaseAssistantTest
from frappe_assistant_core.utils.page_test_session import load, record

ROLE = "FAC Test Page As Role"
STEP = {"action": "click", "selector": "button", "text": "Take"}


class TestTestPageAs(BaseAssistantTest):
    def setUp(self):
        super().setUp()
        if not frappe.db.exists("Role", ROLE):
            frappe.get_doc({"doctype": "Role", "role_name": ROLE, "desk_access": 1}).insert(
                ignore_permissions=True
            )
        self.holder = self.make_throwaway_user("holder", roles=(ROLE,))
        self.outsider = self.make_desk_user("outsider")
        send = patch.object(browser_bridge, "send_browser_tool_call", autospec=True)
        wait = patch.object(browser_bridge, "wait_for_browser_response", autospec=True)
        self.send, self.wait = send.start(), wait.start()
        self.addCleanup(send.stop)
        self.addCleanup(wait.stop)
        self.browser_result = {"load": {"errors": [], "page_text": "Board"}, "steps": []}
        self.wait.side_effect = lambda **_: (self.browser_result, None)

    def insert_page(self, **fields) -> str:
        doc = frappe.get_doc(
            {
                "doctype": "FAC Page",
                "title": "Breakdowns",
                "slug": f"test-page-as-{frappe.generate_hash(length=8).lower()}",
                "html": "<div>Board</div>",
                "style": "",
                "visibility": SHARED,
                "roles": [{"role": ROLE}],
                **fields,
            }
        )
        doc.insert(ignore_permissions=True)
        return doc.name

    def run_tool(self, page: str, user: str, steps: list | None = None) -> dict:
        return TestPageAs().execute({"page": page, "user": user, "steps": steps if steps is not None else []})

    def sent_token(self) -> str:
        return self.send.call_args.kwargs["params"]["token"]

    def test_personal_page_is_refused(self):
        page = self.insert_page(visibility=PERSONAL)

        result = self.run_tool(page, self.holder)

        self.assertFalse(result["success"])
        self.assertIn("personal pages open for their owner only", result["error"])
        self.send.assert_not_called()

    def test_user_who_cannot_open_is_told_so(self):
        page = self.insert_page(published=1)

        result = self.run_tool(page, self.outsider)

        self.assertFalse(result["success"])
        self.assertIn(self.outsider, result["error"])
        self.send.assert_not_called()

    def test_disabled_user_is_refused(self):
        page = self.insert_page(published=1)
        # An administrator disables the user in Desk (User > Enabled).
        frappe.db.set_value("User", self.holder, "enabled", 0)

        result = self.run_tool(page, self.holder)

        self.assertFalse(result["success"])
        self.assertIn(self.holder, result["error"])
        self.send.assert_not_called()

    def test_draft_is_tested_for_a_role_holder(self):
        page = self.insert_page(published=0)

        result = self.run_tool(page, self.holder)

        self.assertTrue(result["success"])
        self.send.assert_called_once()
        self.assertEqual(self.send.call_args.kwargs["tool_name"], "test_page_as")

    def test_draft_is_refused_for_a_user_without_its_roles(self):
        page = self.insert_page(published=0)

        result = self.run_tool(page, self.outsider)

        self.assertFalse(result["success"])
        self.send.assert_not_called()

    def test_administrator_and_guest_are_refused(self):
        page = self.insert_page(published=1)

        for user in ("Administrator", "Guest"):
            with self.subTest(user=user):
                result = self.run_tool(page, user)
                self.assertFalse(result["success"])
                self.assertIn(user, result["error"])
        self.send.assert_not_called()

    def test_a_system_manager_is_tested_on_a_draft(self):
        page = self.insert_page(published=0)
        manager = self.make_throwaway_user("manager", roles=("System Manager",))

        self.assertTrue(self.run_tool(page, manager)["success"])

    def test_a_draft_with_no_roles_is_refused_for_others(self):
        page = self.insert_page(published=0, roles=[])

        result = self.run_tool(page, self.holder)

        self.assertFalse(result["success"])
        self.send.assert_not_called()

    def test_more_than_20_steps_is_refused(self):
        page = self.insert_page(published=1)

        result = self.run_tool(page, self.holder, [STEP] * 21)

        self.assertFalse(result["success"])
        self.send.assert_not_called()

    def test_a_bad_step_is_refused(self):
        page = self.insert_page(published=1)

        for bad in ({"action": "hover", "selector": "a"}, {"action": "click", "selector": ""}, "click"):
            with self.subTest(step=bad):
                self.assertFalse(self.run_tool(page, self.holder, [bad])["success"])
        self.send.assert_not_called()

    def test_result_merges_the_server_log(self):
        page = self.insert_page(published=1)
        entry = {
            "step": 1,
            "method": "frappe.client.set_value",
            "doctype": "Machine Breakdown",
            "name": "MB-0001",
            "fields": {"status": "In Progress"},
            "outcome": "would_save",
        }

        def browser(**_):
            # Production: the browser's frame posts each call to fac_page_test, which records it.
            record(self.sent_token(), {"step": 0, "method": "frappe.client.get_list", "outcome": "read"})
            record(self.sent_token(), entry)
            return {
                "load": {"errors": [], "unsupported": [], "page_text": "Board"},
                "steps": [
                    {"step": 1, "action": "click", "selector": "button", "found": True, "text_changed": True},
                    {"step": 2, "action": "click", "selector": "#save", "found": True, "text_changed": False},
                    {"step": 3, "action": "click", "selector": "#x", "skipped": True},
                ],
            }, None

        self.wait.side_effect = browser

        result = self.run_tool(page, self.holder, [STEP] * 3)

        self.assertTrue(result["success"])
        self.assertEqual((result["user"], result["page"]), (self.holder, page))
        self.assertEqual(
            result["load"]["requests"], [{"method": "frappe.client.get_list", "outcome": "read"}]
        )
        first, silent, skipped = result["steps"]
        self.assertEqual(first["requests"], [{key: value for key, value in entry.items() if key != "step"}])
        self.assertNotIn("note", first)
        self.assertEqual((silent["requests"], silent["note"]), ([], SILENT_STEP_NOTE))
        self.assertNotIn("note", skipped)
        self.assertIn("untrusted content", result["page_text_note"])
        # Script errors carry text the page wrote (a thrown message), so the note covers them too.
        self.assertIn("errors", result["page_text_note"])

    def test_requests_of_unreported_steps_are_kept(self):
        page = self.insert_page(published=1)

        def browser(**_):
            # Production: the 50 s deadline skips a step whose request already reached the server.
            record(self.sent_token(), {"step": 1, "method": "frappe.client.insert", "outcome": "refused"})
            record(self.sent_token(), {"step": 9, "method": "frappe.client.delete", "outcome": "refused"})
            return {
                "load": {},
                "steps": [{"step": 1, "action": "click", "selector": "a", "skipped": True}],
            }, None

        self.wait.side_effect = browser

        result = self.run_tool(page, self.holder, [STEP])

        self.assertEqual(result["steps"][0]["requests"][0]["method"], "frappe.client.insert")
        self.assertEqual([r["method"] for r in result["unmatched_requests"]], ["frappe.client.delete"])

    def test_browser_result_cannot_override_user_and_page(self):
        page = self.insert_page(published=1)
        self.browser_result = {"load": {}, "steps": [], "user": "x", "page": "y"}

        result = self.run_tool(page, self.holder)

        self.assertEqual((result["user"], result["page"]), (self.holder, page))

    def test_a_step_that_found_nothing_says_so(self):
        page = self.insert_page(published=1)
        self.browser_result = {
            "load": {},
            "steps": [{"step": 1, "action": "click", "selector": "x", "found": False, "text_changed": False}],
        }

        result = self.run_tool(page, self.holder, [STEP])

        self.assertEqual(result["steps"][0]["note"], NOTHING_MATCHED_NOTE)

    def merged_note(self, step: dict) -> str | None:
        page = self.insert_page(published=1)
        self.browser_result = {"load": {}, "steps": [{"step": 1, "text_changed": False, **step}]}

        return self.run_tool(page, self.holder, [STEP])["steps"][0].get("note")

    def test_a_fill_step_with_no_requests_is_not_called_silent(self):
        # page_text is innerText: it never shows an input's value, so a fill never changes it.
        self.assertIsNone(self.merged_note({"action": "fill", "selector": "input", "found": True}))

    def test_a_hidden_click_says_it_was_not_clicked(self):
        note = self.merged_note({"action": "click", "selector": "button", "found": True, "hidden": True})

        self.assertEqual(note, HIDDEN_STEP_NOTE)

    def test_a_visible_click_that_did_nothing_is_called_silent(self):
        note = self.merged_note({"action": "click", "selector": "button", "found": True, "hidden": False})

        self.assertEqual(note, SILENT_STEP_NOTE)

    def test_a_malformed_browser_step_does_not_break_the_merge(self):
        page = self.insert_page(published=1)
        self.browser_result = {"load": {}, "steps": [{"action": "click"}]}

        self.assertTrue(self.run_tool(page, self.holder, [STEP])["success"])

    def test_token_is_discarded(self):
        page = self.insert_page(published=1)

        self.run_tool(page, self.holder)

        with self.assertRaises(frappe.PermissionError):
            load(self.sent_token())

    def test_token_is_discarded_when_the_browser_times_out(self):
        page = self.insert_page(published=1)
        self.wait.side_effect = lambda **_: (None, None)

        result = self.run_tool(page, self.holder)

        self.assertFalse(result["success"])
        with self.assertRaises(frappe.PermissionError):
            load(self.sent_token())

    def test_token_is_discarded_when_the_browser_call_raises(self):
        page = self.insert_page(published=1)
        self.wait.side_effect = RuntimeError("socket down")

        with self.assertRaises(RuntimeError):
            self.run_tool(page, self.holder)

        with self.assertRaises(frappe.PermissionError):
            load(self.sent_token())

    def test_tool_metadata(self):
        tool = TestPageAs()

        self.assertEqual(tool.tool_name, "test_page_as")
        self.assertEqual(tool._timeout, 60)
        self.assertEqual(tool.required_roles, ["System Manager"])
