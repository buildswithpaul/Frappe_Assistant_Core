"""The user's connected apps as Flow tools (frappe_assistant_core/flow/apps.py, #35741).

Calls go through Flow's own tool callback, as in test_flow_tools. FAC Cloud is the SDK
client, autospecced from the pinned SDK so a call with a wrong method or argument fails
here; its answers are the shapes assistant_runtime.api.connected_apps returns, as
captured from the real endpoints.
"""

import copy
import json
import unittest
from unittest.mock import create_autospec, patch

import frappe
from assistant_runtime_sdk import AssistantRuntimeClient

from frappe_assistant_core.flow import flow_installed
from frappe_assistant_core.flow.offered_tools import HOOK_PATHS
from frappe_assistant_core.tests.test_flow_tools import APP, FlowChatTestCase

LIST, CALL = "connected_apps", "call_connected_app"
APPS = [
    {
        "app": "Notes",
        "error": None,
        "tools": [
            {
                "name": "find_note",
                "description": "Find a note.",
                "input_schema": {"type": "object", "properties": {"query": {"type": "string"}}},
                "read_only": True,
            },
            {
                "name": "write_note",
                "description": "Write a note.",
                "input_schema": {"type": "object", "properties": {"text": {"type": "string"}}},
                "read_only": False,
            },
        ],
    },
    {
        "app": "Tracker",
        "error": "FAC Cloud couldn't reach Tracker. Check that it is online, then try again.",
        "tools": [],
    },
]
DOWN = {"error": "Failed to connect to connected_apps.list_connected_apps", "_ar_unreachable": True}
FIND = {"app": "Notes", "tool": "find_note", "arguments": {"query": "supplier"}}
WRITE = {"app": "Notes", "tool": "write_note", "arguments": {"text": "hi"}}


@unittest.skipUnless(flow_installed(), "needs Frappe Flow (v16.60+)")
class TestConnectedAppsInFlow(FlowChatTestCase):
    def setUp(self):
        super().setUp()
        self.open_chat()
        self.cloud = create_autospec(AssistantRuntimeClient, instance=True)
        self.cloud.list_connected_apps.return_value = {"apps": copy.deepcopy(APPS)}
        self.cloud.call_connected_app.return_value = {"status": "success", "content": [{"text": "wrote hi"}]}
        self.client = self.patch("frappe_assistant_core.flow.apps._client", return_value=self.cloud)
        # FAC asks FAC Cloud whether the user is a FAC Chat member; a seated user is.
        self.member = self.patch(
            "frappe_assistant_core.chat.api.settings.access._is_faco_member", return_value=True
        )

    def open_chat(self):
        """A chat with both tools on a site connected to FAC Cloud with FAC Chat on. Run again after
        a call that fails: Flow rolls the whole transaction back, this test's chat included."""
        from frappe.flow.lib.agent import sync_tools

        sync_tools()
        self.on_fac_cloud(True)
        # What switching FAC Chat on in its settings saves.
        frappe.db.set_single_value("Assistant Core Settings", "enable_fac_chat", 1)
        frappe.local._fac_chat_enabled = None
        self.session = self.session_for("Administrator", [LIST, CALL])

    def patch(self, target, **kwargs):
        patcher = patch(target, **kwargs)
        self.addCleanup(patcher.stop)
        return patcher.start()

    @property
    def ar_user(self) -> str:
        from frappe_assistant_core.chat.api.auth import _ar_user_id

        return _ar_user_id("Administrator")

    def run_tool(self, arguments, mode="execute"):
        return self.call(self.session, CALL, arguments, mode=mode)

    def text(self, reply):
        self.assertFalse(reply["is_error"], reply["content"])
        return reply["content"]

    def error(self, reply):
        self.assertTrue(reply["is_error"], reply)
        return reply["content"]

    def approve_everything(self):
        # How Flow starts every trigger's chat, and any chat set to approve everything.
        frappe.db.set_value("Flow Session", self.session, "approval_mode", "Auto-approve")

    def test_flow_imports_both_tools(self):
        self.assertIn(f"{APP}.flow.apps.{LIST}", HOOK_PATHS)
        self.assertIn(f"{APP}.flow.apps.{CALL}", HOOK_PATHS)
        rows = {
            name: frappe.db.get_value(
                "Flow Tool", f"{APP}/{name}", ["type", "import_path", "requires_confirmation"], as_dict=True
            )
            for name in (LIST, CALL)
        }
        self.assertEqual((rows[LIST].type, rows[LIST].import_path), ("Imported", f"{APP}.flow.apps.{LIST}"))
        self.assertEqual(rows[LIST].requires_confirmation, 0)
        self.assertEqual(rows[CALL].requires_confirmation, 1)

    def test_a_call_waits_for_a_background_job_flow_waits_on(self):
        from frappe.flow.daemon.callback import tool_callback
        from frappe.flow.tools.builtins import tool_call_name

        # Flow's callback times out at 120 s; FAC Cloud may take eight minutes to answer. The Flow
        # server sends a result token with every call it can wait for; the job posts to it.
        with patch("frappe.enqueue") as enqueue:
            reply = tool_callback(self.session, tool_call_name(f"{APP}/{CALL}"), FIND, result_token="t")
        self.assertTrue(reply["pending"])
        self.assertEqual(enqueue.call_args.kwargs["queue"], "long")

    def test_lists_the_users_apps_with_their_tools(self):
        listed = json.loads(self.text(self.call(self.session, LIST, {})))
        self.assertEqual(listed, {"apps": APPS})
        self.cloud.list_connected_apps.assert_called_once_with(self.ar_user)

    def test_no_apps_points_to_connections_in_fac_chat(self):
        self.cloud.list_connected_apps.return_value = {"apps": []}
        self.assertIn(
            "Connect one from Connections in FAC Chat", self.text(self.call(self.session, LIST, {}))
        )

    def test_a_read_only_tool_runs_without_asking(self):
        self.assertEqual(self.run_tool(FIND, mode="confirm"), {"requires_confirmation": False})

    def test_a_tool_that_changes_data_asks_a_person_with_its_arguments(self):
        asked = self.run_tool(WRITE, mode="confirm")
        self.assertIn('Run write_note in Notes:\n{\n  "text": "hi"\n}', asked["prompt"])
        # needs_user keeps Flow's auto-reviewer from answering the card.
        self.assertTrue(asked["needs_user"])

    def test_each_call_heeds_the_tools_mark_as_it_is_now(self):
        self.call(self.session, LIST, {})
        # The user sets find_note to "ask every time" in FAC Chat: FAC Cloud now lists it as not read-only.
        self.cloud.list_connected_apps.return_value["apps"][0]["tools"][0]["read_only"] = False
        self.assertIn("prompt", self.run_tool(FIND, mode="confirm"))

    def test_a_tool_or_app_fac_cloud_does_not_list_asks(self):
        self.assertIn("prompt", self.run_tool({"app": "Notes", "tool": "secret_tool"}, mode="confirm"))
        self.assertIn("prompt", self.run_tool({"app": "Ghost", "tool": "find_note"}, mode="confirm"))

    def test_a_listing_that_fails_asks(self):
        self.cloud.list_connected_apps.return_value = DOWN
        self.assertIn("prompt", self.run_tool(FIND, mode="confirm"))

    def test_an_approved_call_runs_as_the_user_without_listing_again(self):
        self.assertEqual(self.text(self.run_tool(WRITE)), "wrote hi")
        self.cloud.call_connected_app.assert_called_once_with(
            self.ar_user, "Notes", "write_note", {"text": "hi"}
        )
        self.cloud.list_connected_apps.assert_not_called()

    def test_fac_clouds_own_refusal_is_the_calls_error(self):
        # FAC Cloud refuses a blocked tool, or an app the user has not connected, in its result.
        refused = "Nope is not one of your connected apps. List them again to see which are."
        self.cloud.call_connected_app.return_value = {"status": "error", "content": [{"text": refused}]}
        self.assertEqual(self.error(self.run_tool({"app": "Nope", "tool": "find_note"})), refused)

    def test_a_chat_that_approves_everything_runs_reads_only(self):
        self.approve_everything()
        self.assertEqual(self.text(self.run_tool(FIND)), "wrote hi")
        self.assertIn("this chat approves calls by itself", self.error(self.run_tool(WRITE)))
        self.cloud.call_connected_app.assert_called_once()

    def test_a_chat_that_approves_everything_says_when_fac_cloud_is_down(self):
        self.approve_everything()
        self.cloud.list_connected_apps.return_value = DOWN
        self.assertEqual(
            self.error(self.run_tool(FIND)), "FAC Cloud can't be reached right now. Try again in a minute."
        )
        self.cloud.call_connected_app.assert_not_called()

    def test_an_unapproved_read_only_call_cannot_change_data(self):
        from frappe.flow.lib.tool import ToolContext

        from frappe_assistant_core.flow import apps

        # Not reachable from Flow 16.60, which never sets read_only for app tools: the guard for one that does.
        ctx = ToolContext(session_id=self.session, agent="a", user="Administrator", read_only=True)
        with self.assertRaises(frappe.PermissionError):
            apps.call_connected_app(app="Notes", tool="write_note", arguments={}, ctx=ctx)
        self.assertEqual(apps.call_connected_app(app="Notes", tool="find_note", ctx=ctx), "wrote hi")

    def test_without_access_the_tools_say_why_and_never_reach_fac_cloud(self):
        cases = [
            ("connected to FAC Cloud", lambda: self.on_fac_cloud(False)),
            # Registered, but the tenant secret is gone: FAC's client factory then gives no client.
            ("connected to FAC Cloud", lambda: setattr(self.client, "return_value", None)),
            (
                "switched off on this site",
                lambda: frappe.db.set_single_value("Assistant Core Settings", "enable_fac_chat", 0),
            ),
            ("FAC Chat access, which you don't have", lambda: setattr(self.member, "return_value", False)),
        ]
        for reason, refuse in cases:
            with self.subTest(reason=reason):
                refuse()
                frappe.local._fac_chat_enabled = None
                self.assertEqual(self.run_tool(FIND, mode="confirm"), {"requires_confirmation": False})
                for tool, arguments in ((LIST, {}), (CALL, WRITE)):
                    self.assertIn(reason, self.text(self.call(self.session, tool, arguments)))
                self.on_fac_cloud(True)
                frappe.db.set_single_value("Assistant Core Settings", "enable_fac_chat", 1)
                self.client.return_value = self.cloud
                self.member.return_value = True
        self.cloud.list_connected_apps.assert_not_called()
        self.cloud.call_connected_app.assert_not_called()

    def test_fac_clouds_refusals_and_outages_are_worded_for_the_user(self):
        cases = [
            (
                {"error": "Failed to connect", "_ar_unreachable": True},
                "FAC Cloud can't be reached right now.",
            ),
            (
                {"error": "Request to connected_apps.call_connected_app timed out", "_ar_unreachable": True},
                "FAC Cloud did not answer in time. write_note in Notes may still have run",
            ),
            (
                {"error": "Terms…", "status_code": 403, "error_code": "TERMS_NOT_ACCEPTED"},
                "FAC Cloud's terms need accepting first.",
            ),
            (
                {"error": "You have no seat.", "status_code": 403, "error_code": "NO_SEAT"},
                "FAC Cloud refused this: You have no seat. Open FAC Chat to check your account.",
            ),
        ]
        for failure, message in cases:
            with self.subTest(message=message):
                self.open_chat()
                self.cloud.call_connected_app.return_value = {
                    "status": "error",
                    "content": [{"text": failure["error"]}],
                    **failure,
                }
                self.assertIn(message, self.error(self.run_tool(WRITE)))
        self.open_chat()
        self.cloud.list_connected_apps.return_value = DOWN
        self.assertIn("FAC Cloud can't be reached right now.", self.error(self.call(self.session, LIST, {})))

    def test_busy_is_said_in_facs_words(self):
        self.cloud.call_connected_app.return_value = {
            "status": "error",
            "content": [{"text": "AR's wording"}],
            "error": "AR's wording",
            "status_code": 429,
        }
        self.assertEqual(
            self.error(self.run_tool(FIND)), "FAC Cloud is busy right now. Try again in a few seconds."
        )
