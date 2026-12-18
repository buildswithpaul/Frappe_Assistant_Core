"""FAC's own tools in Frappe Flow (frappe_assistant_core/flow/tools.py, #35738).

Calls go through Flow's own tool callback, the function the Flow server calls on
the site for each tool call, so Flow's lookup, user switch and approval protocol
are the real ones. Several tests pin a Flow behaviour this relies on, so they
fail if Flow changes it.
"""

import subprocess
import sys
import unittest
from unittest.mock import patch

import frappe
from frappe.tests.utils import FrappeTestCase

from frappe_assistant_core.flow import flow_installed
from frappe_assistant_core.flow.offered_tools import FLOW_TOOLS, HOOK_PATHS

APP = "frappe_assistant_core"
READ_TOOL, WRITE_TOOL, ADMIN_TOOL = "recent_errors", "send_email", "test_as_user"
OFFERED = {name for names in FLOW_TOOLS.values() for name in names}


class FlowChatTestCase(FrappeTestCase):
    """Flow chats and Flow's own tool callback, for tests of the tools FAC gives Flow."""

    def setUp(self):
        super().setUp()
        frappe.set_user("Administrator")
        frappe.db.savepoint("flow_tools_test")
        self.addCleanup(self.undo)
        self.addCleanup(self.clear_tool_cache)
        from frappe.flow.lib.agent import sync_tools

        # What migrate runs after FAC is installed or updated: the hook's tools as Flow Tools.
        sync_tools()

    def tearDown(self):
        frappe.set_user("Administrator")
        super().tearDown()

    @staticmethod
    def undo():
        """Back to where the test began. A refused call has already rolled back the whole
        transaction, as Flow's callback does for any call that raises."""
        try:
            frappe.db.rollback(save_point="flow_tools_test")
        except frappe.db.OperationalError:
            frappe.db.rollback()

    @staticmethod
    def clear_tool_cache():
        from frappe_assistant_core.core.tool_registry import get_tool_registry

        get_tool_registry().clear_cache()

    def session_for(self, user: str, tools: list[str]) -> str:
        """A Flow chat of `user`'s with an agent that has `tools`: in production an admin
        attaches the Imported tools to an agent, and the user opens a chat with it."""
        agent = frappe.get_doc(
            {
                "doctype": "Flow Agent",
                "title": f"FAC tools test {frappe.generate_hash(length=6)}",
                "model": self.chat_model(),
                "instructions": "Test.",
                "tools": [{"tool": f"{APP}/{name}"} for name in tools],
            }
        ).insert(ignore_permissions=True)
        session = frappe.get_doc({"doctype": "Flow Session", "agent": agent.name})
        session.insert(ignore_permissions=True)
        frappe.db.set_value("Flow Session", session.name, "owner", user, update_modified=False)
        return session.name

    @staticmethod
    def chat_model() -> str:
        """The site's chat model. An admin adds one before any agent can be made; a new site
        (as in CI) has none, so the test adds one, as Flow's own tests do."""
        model = frappe.db.get_value("Flow Model", {"enabled": 1, "embedding": 0})
        if model:
            return model
        return (
            frappe.get_doc(
                {
                    "doctype": "Flow Model",
                    "title": "FAC tools test model",
                    "model_id": "openai/gpt-4o-mini",
                    "enabled": 1,
                }
            )
            .insert(ignore_permissions=True)
            .name
        )

    def call(self, session: str, tool: str, arguments: dict, mode: str = "execute") -> dict:
        from frappe.flow.daemon.callback import tool_callback
        from frappe.flow.tools.builtins import tool_call_name

        # The model calls an app's tool <app>__<name>, and the Flow server calls back with that.
        return tool_callback(session, tool_call_name(f"{APP}/{tool}"), arguments, mode=mode)

    def plain_user(self, assistant_enabled: int = 1) -> str:
        """A user with no roles. FAC is on for them unless said otherwise, as an admin sets it
        on the user (Assistant Enabled)."""
        user = frappe.get_doc(
            {
                "doctype": "User",
                "email": f"flow-tools-{frappe.generate_hash(length=6)}@example.invalid",
                "first_name": "Plain",
                "send_welcome_email": 0,
            }
        ).insert(ignore_permissions=True)
        frappe.db.set_value("User", user.name, "assistant_enabled", assistant_enabled)
        return user.name

    def audit_rows(self, tool: str, user: str) -> int:
        return frappe.db.count("Assistant Audit Log", {"tool_name": tool, "user": user})

    def on_fac_cloud(self, registered: bool):
        """What registering with FAC Cloud, or resetting it, leaves in FAC Chat Settings."""
        status = "Registered" if registered else "Not Registered"
        frappe.db.set_single_value("FAC Chat Settings", "registration_status", status)


@unittest.skipUnless(flow_installed(), "needs Frappe Flow (v16.60+)")
class TestFacToolsInFlow(FlowChatTestCase):
    def test_migrate_writes_each_offered_tool_as_a_locked_imported_flow_tool(self):
        from frappe.flow.lib.agent import sync_tools

        sync_tools()
        for name in sorted(OFFERED):
            with self.subTest(tool=name):
                row = frappe.db.get_value(
                    "Flow Tool",
                    f"{APP}/{name}",
                    ["type", "is_system_generated", "import_path", "requires_confirmation"],
                    as_dict=True,
                )
                self.assertEqual(row.type, "Imported")
                self.assertEqual(row.is_system_generated, 1)
                self.assertEqual(row.import_path, f"{APP}.flow.tools.{name}")
                # A callable answer is stored as "may ask"; Flow asks the tool on each call.
                self.assertEqual(row.requires_confirmation, 1)

    def test_flow_reads_the_hook_and_finds_each_tool_where_it_points(self):
        from frappe.flow.lib.agent import _tool_import_path

        self.assertEqual(frappe.get_hooks("flow_tools", app_name=APP), HOOK_PATHS)
        for path in HOOK_PATHS:
            with self.subTest(path=path):
                self.assertEqual(_tool_import_path(frappe.get_attr(path)), path)

    def test_a_tool_runs_as_the_chat_user_and_is_audited_as_flows(self):
        session = self.session_for("Administrator", [READ_TOOL])
        before = self.audit_rows(READ_TOOL, "Administrator")
        reply = self.call(session, READ_TOOL, {})
        self.assertFalse(reply["is_error"], reply["content"])
        self.assertEqual(self.audit_rows(READ_TOOL, "Administrator"), before + 1)
        row = frappe.get_last_doc("Assistant Audit Log", filters={"tool_name": READ_TOOL})
        self.assertEqual((row.client_id, row.session_id), ("Frappe Flow", session))

    def test_a_user_with_fac_switched_off_is_refused(self):
        user = self.plain_user(assistant_enabled=0)
        reply = self.call(self.session_for(user, [READ_TOOL]), READ_TOOL, {})
        self.assertTrue(reply["is_error"])
        self.assertEqual(reply["content"], f"Assistant access is disabled for user {user}")

    def test_a_user_without_permission_is_refused_as_fac_refuses_them(self):
        from frappe_assistant_core.core.tool_registry import get_tool_registry

        user = self.plain_user()
        session = self.session_for(user, [READ_TOOL])
        reply = self.call(session, READ_TOOL, {})
        frappe.set_user(user)
        with self.assertRaises(PermissionError) as fac:
            get_tool_registry().execute_tool(READ_TOOL, {})
        self.assertTrue(reply["is_error"])
        self.assertEqual(reply["content"], str(fac.exception))

    def test_a_tool_switched_off_in_fac_fails_with_facs_message(self):
        session = self.session_for("Administrator", [READ_TOOL])
        # What FAC's tool settings save when an admin switches the tool off.
        config = frappe.get_doc("FAC Tool Configuration", {"tool_name": READ_TOOL})
        config.enabled = 0
        config.save(ignore_permissions=True)
        self.clear_tool_cache()
        reply = self.call(session, READ_TOOL, {})
        self.assertTrue(reply["is_error"])
        self.assertEqual(reply["content"], f"Tool '{READ_TOOL}' is not accessible")

    def test_fac_cloud_tools_need_the_site_connected(self):
        self.on_fac_cloud(False)
        session = self.session_for("Administrator", ["get_crm_activity", READ_TOOL])
        self.assertFalse(self.call(session, READ_TOOL, {})["is_error"])
        self.assert_needs_fac_cloud(session, "get_crm_activity")

    def test_a_fac_cloud_tool_whose_app_is_missing_still_needs_the_site_connected(self):
        from frappe_assistant_core.utils.plugin_manager import get_plugin_manager

        self.on_fac_cloud(False)
        session = self.session_for("Administrator", ["get_crm_activity"])
        manager = get_plugin_manager()
        self.addCleanup(manager._load_tools)
        # A site without Frappe CRM: FAC's plugin manager leaves the CRM tools out as it loads.
        with patch("frappe_assistant_core.plugins.faco.crm.tool.crm_installed", return_value=False):
            manager._load_tools()
            self.assert_needs_fac_cloud(session, "get_crm_activity")

    def assert_needs_fac_cloud(self, session: str, tool: str):
        reply = self.call(session, tool, {})
        self.assertTrue(reply["is_error"])
        self.assertEqual(
            reply["content"],
            f"{tool} needs this site connected to FAC Cloud. Connect it in FAC Chat Settings.",
        )

    def test_a_tool_whose_app_is_missing_says_which(self):
        from frappe_assistant_core.utils.plugin_manager import get_plugin_manager

        self.on_fac_cloud(True)
        session = self.session_for("Administrator", ["get_crm_activity"])
        manager = get_plugin_manager()
        self.addCleanup(manager._load_tools)
        # A site without Frappe CRM: FAC's plugin manager leaves the CRM tools out as it loads.
        with patch("frappe_assistant_core.plugins.faco.crm.tool.crm_installed", return_value=False):
            manager._load_tools()
            reply = self.call(session, "get_crm_activity", {})
        self.assertTrue(reply["is_error"])
        self.assertEqual(reply["content"], "Frappe CRM is not installed")

    def test_a_tool_that_changes_data_asks_and_one_that_reads_does_not(self):
        session = self.session_for("Administrator", [READ_TOOL, WRITE_TOOL])
        self.assertEqual(self.call(session, READ_TOOL, {}, mode="confirm"), {"requires_confirmation": False})
        asked = self.call(session, WRITE_TOOL, {"subject": "Hi"}, mode="confirm")
        self.assertIn("prompt", asked)

    def test_a_sending_tool_waits_for_a_person(self):
        session = self.session_for("Administrator", [WRITE_TOOL])
        # needs_user keeps Flow's auto-reviewer from answering the card.
        self.assertTrue(self.call(session, WRITE_TOOL, {}, mode="confirm").get("needs_user"))

    def test_a_chat_that_approves_everything_runs_reads_only(self):
        session = self.session_for("Administrator", [READ_TOOL, WRITE_TOOL])
        # How Flow starts every trigger's chat, and any chat set to approve everything.
        frappe.db.set_value("Flow Session", session, "approval_mode", "Auto-approve")
        self.assertFalse(self.call(session, READ_TOOL, {})["is_error"])
        reply = self.call(
            session, WRITE_TOOL, {"recipients": "ops@example.invalid", "subject": "x", "message": "y"}
        )
        self.assertTrue(reply["is_error"])
        self.assertIn("this chat approves calls by itself", reply["content"])

    def test_a_tool_an_admin_marks_privileged_waits_for_a_person(self):
        # test_as_user is a core tool, so every site has it; it only reads until marked privileged.
        session = self.session_for("Administrator", [ADMIN_TOOL])
        self.assertEqual(self.call(session, ADMIN_TOOL, {}, mode="confirm"), {"requires_confirmation": False})
        # What FAC's tool settings save when an admin changes the tool's category.
        config = frappe.get_doc("FAC Tool Configuration", {"tool_name": ADMIN_TOOL})
        config.category_override = 1
        config.tool_category = "privileged"
        config.save(ignore_permissions=True)
        self.assertTrue(self.call(session, ADMIN_TOOL, {}, mode="confirm").get("needs_user"))

    def test_a_tool_that_cannot_be_built_leaves_the_others(self):
        from frappe_assistant_core.flow import tools

        self.addCleanup(
            frappe.db.delete, "Error Log", {"method": "FAC tool no_such_tool not offered to Flow"}
        )
        with patch.dict(tools.FLOW_TOOLS, {"core": ("no_such_tool", WRITE_TOOL)}, clear=True):
            tools._define_tools()
        self.assertFalse(hasattr(tools, "no_such_tool"))
        self.assertTrue(
            frappe.db.exists("Error Log", {"method": "FAC tool no_such_tool not offered to Flow"})
        )
        self.assertEqual(getattr(tools, WRITE_TOOL).name, WRITE_TOOL)

    def test_the_tools_own_question_is_what_the_user_approves(self):
        session = self.session_for("Administrator", [WRITE_TOOL])
        arguments = {"recipients": "ops@example.invalid", "subject": "Stock count", "message": "Hello"}
        asked = self.call(session, WRITE_TOOL, arguments, mode="confirm")
        self.assertIn("Send the email 'Stock count' to ops@example.invalid?", asked["prompt"])

    def test_a_failed_call_says_why_and_keeps_its_audit_row(self):
        # Flow rolls back a call that raises, which would take FAC's audit row with it.
        session = self.session_for("Administrator", ["get_import_schema"])
        before = self.audit_rows("get_import_schema", "Administrator")
        reply = self.call(session, "get_import_schema", {})
        self.assertIn("Missing required field", reply["content"])
        self.assertEqual(self.audit_rows("get_import_schema", "Administrator"), before + 1)

    def test_flow_code_cannot_reach_fac_tools(self):
        # Flow sets ctx.read_only only while execute runs code unapproved, and that code gets
        # Flow's builtins alone. If Flow ever offers app tools there, the guard below matters.
        from frappe.flow.utils.safe_exec import _flow_builtins

        self.assertFalse(set(_flow_builtins()) & OFFERED)

    def test_an_unapproved_read_only_call_cannot_run_a_tool_that_writes(self):
        from frappe.flow.lib.tool import ToolContext

        from frappe_assistant_core.flow import tools

        # Not reachable from Flow 16.60 (see the test above): the guard for a Flow that is.
        ctx = ToolContext(session_id="s", agent="a", user="Administrator", read_only=True)
        with self.assertRaises(frappe.PermissionError):
            getattr(tools, WRITE_TOOL)(recipients="ops@example.invalid", subject="x", message="y", ctx=ctx)
        self.assertTrue(getattr(tools, READ_TOOL)(ctx=ctx))

    def test_fac_still_imports_without_flow(self):
        # Frappe v15 has no Flow: loading FAC's hooks must not import it.
        code = (
            "import sys, frappe_assistant_core.hooks;"
            "sys.exit(any(m == 'frappe.flow' or m.startswith('frappe.flow.') for m in sys.modules))"
        )
        self.assertEqual(subprocess.run([sys.executable, "-c", code]).returncode, 0)
