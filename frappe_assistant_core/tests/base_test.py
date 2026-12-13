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
Base test class for Frappe Assistant Core tests
Provides common setup and utilities for all test classes
"""

import json
from contextlib import contextmanager
from unittest.mock import MagicMock, patch

import frappe

from frappe_assistant_core.marketplace import usage

# Frappe v16 moved IntegrationTestCase into frappe.tests.classes; on v15 the
# same class-level transaction + rollback contract is FrappeTestCase in
# frappe.tests.utils, and frappe.tests.classes does not exist at all. Importing
# only the v16 path makes the whole FAC suite unimportable on v15, which is why
# `Server (version-15)` could not collect a single test.
try:
    from frappe.tests.classes.integration_test_case import IntegrationTestCase
except ImportError:  # Frappe v15
    from frappe.tests.utils import FrappeTestCase as IntegrationTestCase

# The one role of the "someone else" a test acts as: desk access and no permission rules, which
# is what a role an administrator has just added looks like. Every right its user has then comes
# from the rules Frappe gives every desk user (All, Desk User). No role Frappe ships does this on
# every version (v16 dropped the blog roles the tests used), so the role is made here when missing.
NO_RIGHTS_ROLE = "FAC Test No Rights"


def discard_buffered_usage_counts() -> None:
    """Drop the usage counts buffered in the dev site's Redis, which no test transaction rolls back."""
    frappe.cache.delete(*(usage._buffer_key(day) for day in usage._buffered_days()))


def item_hsn_fields() -> dict:
    """The HSN code a test Item needs on this site: ``{"gst_hsn_code": ...}`` or ``{}``.

    India Compliance adds ``gst_hsn_code`` to Item and refuses a sales Item without a GST HSN
    Code, so an Item fixture can't be saved there without one. An eight-digit code is valid at
    every "minimum HSN digits" setting. Without India Compliance there is no such field, and
    nothing is set.
    """
    if not frappe.get_meta("Item").has_field("gst_hsn_code"):
        return {}
    codes = frappe.get_all(
        "GST HSN Code", filters={"name": ("like", "_" * 8)}, pluck="name", order_by="name", limit=1
    )
    return {"gst_hsn_code": codes[0]} if codes else {}


CUSTOM_TEST_DOCTYPE = "FAC Test Chat Record"


def ensure_custom_test_doctype() -> str:
    """A DocType with ``custom=1``, as a user builds one in Desk or through chat.

    Creating a DocType runs DDL, which commits, so it cannot live inside a test's rolled-back
    transaction. Call this from ``setUpClass`` BEFORE ``super().setUpClass()``: it is created
    once and kept (like Frappe's own test records), and ``setUpClass`` commits the rest of the
    insert; the records tests insert are rolled back.
    """
    if not frappe.db.exists("DocType", CUSTOM_TEST_DOCTYPE):
        frappe.get_doc(
            {
                "doctype": "DocType",
                "name": CUSTOM_TEST_DOCTYPE,
                "module": "Custom",
                "custom": 1,
                "fields": [{"fieldname": "title", "label": "Title", "fieldtype": "Data"}],
                "permissions": [{"role": "System Manager", "read": 1, "write": 1, "create": 1, "delete": 1}],
            }
        ).insert(ignore_permissions=True)
    return CUSTOM_TEST_DOCTYPE


class BaseAssistantTest(IntegrationTestCase):
    """Base test class with common setup and utilities"""

    SHOW_TRANSACTION_COMMIT_WARNINGS = True

    def name_customers_by(self, mode: str) -> None:
        """Customers are named by ``mode`` ("Customer Name" or "Naming Series") for this test.

        Only what Customer.autoname reads is patched: the default is never written, because a
        commit later in the test (an import's row-by-row commits) would make it permanent.
        """
        real = frappe.defaults.get_global_default

        def get_global_default(key, *args, **kwargs):
            return mode if key == "cust_master_name" else real(key, *args, **kwargs)

        patcher = patch.object(frappe.defaults, "get_global_default", get_global_default)
        patcher.start()
        self.addCleanup(patcher.stop)

    @classmethod
    def setUpClass(cls):
        """Set up class-level test environment.

        Extends IntegrationTestCase's class-level transaction setup. The
        monkey-patched commit() runs INSIDE the IntegrationTestCase
        transaction, so any production code that calls frappe.db.commit()
        during a test silently no-ops and gets rolled back at class teardown.
        """
        super().setUpClass()

        # Ensure we're in test mode
        frappe.flags.in_test = True

        # Set default user
        if not hasattr(frappe, "session") or not frappe.session.user:
            # nosemgrep: frappe-setuser — test bootstrap; tests run in isolated transaction
            frappe.set_user("Administrator")

        cls._block_commits()
        cls._delete_files_from_disk_at_once()
        # Every page open, skill read, prompt use and turn a test makes is counted there.
        cls.addClassCleanup(discard_buffered_usage_counts)

    @classmethod
    def _delete_files_from_disk_at_once(cls):
        """Delete a File's content from disk when the File is deleted, as Frappe 15 does.

        Frappe 16 (November 2026) queues it for after the commit, which a test never reaches
        (``_block_commits``). A deleted file then stayed on disk: the next upload of the same
        name got a hash suffix (customers.csv became customers3f2a1b.csv), and a file a test
        expects gone was still there. Worse, a test that commits for real ran every delete
        queued before it, and one could remove the test's own file of that name.

        While a File's on_trash runs, its own disk delete runs instead of being queued; every
        other callback is queued as before. Frappe 15 deletes at once and queues nothing, so
        nothing changes there.
        """
        from frappe.core.doctype.file.file import File
        from frappe.utils import CallbackManager

        on_trash = File.on_trash
        add = CallbackManager.add

        def on_trash_now(doc, *args, **kwargs):
            def add_or_run(manager, func):
                if getattr(func, "__self__", None) is doc and (
                    getattr(func, "__func__", None) is File._delete_file_on_disk
                ):
                    return func()
                return add(manager, func)

            with patch.object(CallbackManager, "add", add_or_run):
                return on_trash(doc, *args, **kwargs)

        patcher = patch.object(File, "on_trash", on_trash_now)
        patcher.start()
        cls.addClassCleanup(patcher.stop)

    @classmethod
    def _block_commits(cls):
        """Replace frappe.db.commit with a no-op for the duration of the test class.

        Production code (API endpoints, scheduler jobs, doc lifecycle hooks)
        legitimately calls frappe.db.commit(). When that code runs inside a
        test, the commit permanently writes test data to the dev database,
        defeating IntegrationTestCase's automatic rollback.

        This method monkey-patches commit() to a no-op and registers cleanup
        via addClassCleanup (LIFO) to restore it. Because _block_commits
        runs AFTER super().setUpClass() (which registers _rollback_db), the
        restore fires BEFORE _rollback_db — so the real commit is back in
        place when the final rollback runs.
        """
        original_commit = frappe.db.__class__.commit

        # Takes any arguments: Frappe itself calls commit(chain=True), for
        # example in frappe.sessions.delete_session.
        @staticmethod
        def _noop_commit(*args, **kwargs):
            pass

        frappe.db.__class__.commit = _noop_commit
        cls.addClassCleanup(setattr, frappe.db.__class__, "commit", original_commit)

    def setUp(self):
        """Set up test environment for each test"""
        # Clear any existing test data
        self.clear_test_data()

        # Production gets a fresh frappe.local per request; tests share one, so an MCP request in
        # an earlier test would leave its protocol era and client capabilities behind.
        frappe.local.mcp_era = None
        frappe.local.mcp_client_caps = None

        # Set test user
        self.test_user = "Administrator"
        # nosemgrep: frappe-setuser — test bootstrap; tests run in isolated transaction
        frappe.set_user(self.test_user)

        # Ensure plugins are enabled for testing
        self._ensure_plugins_enabled()

    def execute_tool_and_get_result(self, registry, tool_name, arguments):
        """
        Execute a tool via registry and return unwrapped result.

        The registry wraps tool results in a 'result' key, this helper
        extracts the actual tool result for easier testing.
        """
        registry_result = registry.execute_tool(tool_name, arguments)

        # Registry execution should always succeed (unless tool not found)
        self.assertTrue(
            registry_result.get("success"), f"Registry execution failed: {registry_result.get('error')}"
        )

        # Return the actual tool result
        return registry_result.get("result", {})

    def execute_tool_expect_failure(self, registry, tool_name, arguments, expected_error_text=None):
        """
        Execute a tool via registry expecting tool-level failure.
        Returns the tool result for further assertions.

        Works for both failure modes:
        - Tool raised an exception — registry wrapper has success=False and
          error_type set; no inner "result" dict.
        - Tool returned {"success": False, ...} — registry wrapper now also
          has success=False (since the audit-log accuracy fix) with
          error_type="ToolReportedError" and the tool's dict under "result".
        """
        registry_result = registry.execute_tool(tool_name, arguments)

        self.assertFalse(
            registry_result.get("success"),
            f"Tool execution should have failed but succeeded: {registry_result}",
        )

        # Prefer the inner tool dict when present (ToolReportedError path);
        # fall back to the wrapper itself for exception-raising tools.
        tool_result = registry_result.get("result") or registry_result

        if expected_error_text:
            error_text = tool_result.get("error") or registry_result.get("error") or ""
            self.assertIn(expected_error_text, error_text)

        return tool_result

    def tearDown(self):
        """Clean up after each test."""
        self.clear_test_data()
        self.cleanup_mocks()

    @contextmanager
    def enforce_only_for_checks(self):
        """Run code with Frappe's test-mode permission shortcut disabled."""
        sentinel = object()
        flags = getattr(frappe.local, "flags", None)
        created_flags = flags is None

        if created_flags:
            frappe.local.flags = frappe._dict()
            flags = frappe.local.flags

        original_in_test = getattr(flags, "in_test", sentinel)
        flags.in_test = False

        try:
            yield
        finally:
            if original_in_test is sentinel:
                flags.pop("in_test", None)
            else:
                flags.in_test = original_in_test

            if created_flags and not flags:
                del frappe.local.flags

    def _ensure_plugins_enabled(self):
        """Ensure core plugins are enabled for testing"""
        try:
            # Check if Assistant Core Settings exists
            if frappe.db.exists("Assistant Core Settings", "Assistant Core Settings"):
                settings = frappe.get_single("Assistant Core Settings")
                enabled_plugins = json.loads(settings.enabled_plugins_list or "[]")

                # Enable core plugin, and migration's import tools, if not already enabled
                missing = [p for p in ("core", "migration") if p not in enabled_plugins]
                if missing:
                    enabled_plugins += missing
                    settings.enabled_plugins_list = json.dumps(enabled_plugins)
                    settings.save(ignore_permissions=True)
            else:
                # Create settings with core plugin enabled
                doc = frappe.get_doc(
                    {
                        "doctype": "Assistant Core Settings",
                        "server_enabled": 0,
                        "enabled_plugins_list": json.dumps(["core", "migration"]),
                    }
                )
                doc.insert(ignore_permissions=True)

            # Force plugin manager refresh to load enabled plugins
            from frappe_assistant_core.utils.plugin_manager import get_plugin_manager

            plugin_manager = get_plugin_manager()
            plugin_manager.refresh_plugins()

        except Exception as e:
            # Log but don't fail tests if plugin setup fails
            frappe.logger("test").warning(f"Could not ensure plugins enabled: {e}")

    def clear_test_data(self):
        """Clear any test data created during tests"""
        try:
            # Clear test documents if any were created
            test_doctypes = ["Assistant Audit Log"]

            for doctype in test_doctypes:
                if frappe.db.exists("DocType", doctype):
                    frappe.db.delete(doctype, {"name": ("like", "TEST_%")})
        except Exception:
            # Ignore cleanup errors in tests
            pass

    def setup_mocks(self):
        """Set up common mocks for testing"""
        # Store original functions to restore later
        self._original_functions = {}

        # Mock frappe.get_roles to return Administrator by default
        self.mock_get_roles = patch("frappe.get_roles")
        self.mock_get_roles.start()
        frappe.get_roles.return_value = ["Administrator", "System Manager"]

        # Mock frappe.has_permission to return True by default
        self.mock_has_permission = patch("frappe.has_permission")
        self.mock_has_permission.start()
        frappe.has_permission.return_value = True

    def cleanup_mocks(self):
        """Clean up mocks after testing"""
        try:
            if hasattr(self, "mock_get_roles"):
                self.mock_get_roles.stop()
            if hasattr(self, "mock_has_permission"):
                self.mock_has_permission.stop()
        except Exception:
            pass

    def create_test_user(self, email="test@example.com", roles=None):
        """Create a test user for testing"""
        if roles is None:
            roles = ["System Manager"]

        user_doc = frappe.get_doc(
            {"doctype": "User", "email": email, "first_name": "Test", "last_name": "User", "enabled": 1}
        )

        # Add roles
        for role in roles:
            user_doc.append("roles", {"role": role})

        user_doc.insert(ignore_permissions=True)
        return user_doc

    def make_throwaway_user(self, prefix: str, roles: tuple = ()) -> str:
        """A fresh enabled user with a unique email and only ``roles``.

        For tests that must act as someone other than Administrator. The row
        is rolled back with the test transaction. With no ``roles`` it is a
        Website User; pass roles explicitly for role-gated endpoints.
        """
        email = f"{prefix}-{frappe.generate_hash(length=8)}@example.com"
        frappe.get_doc(
            {
                "doctype": "User",
                "email": email,
                "first_name": prefix,
                "enabled": 1,
                "send_welcome_email": 0,
                "roles": [{"role": role} for role in roles],
            }
        ).insert(ignore_permissions=True)
        return email

    def make_desk_user(self, prefix: str) -> str:
        """A fresh desk (System) user whose only own role grants nothing: see ``NO_RIGHTS_ROLE``.

        For tests that must act as an ordinary user without rights on the records they touch.
        The user and the role are rolled back with the test transaction.
        """
        if not frappe.db.exists("Role", NO_RIGHTS_ROLE):
            frappe.get_doc({"doctype": "Role", "role_name": NO_RIGHTS_ROLE, "desk_access": 1}).insert(
                ignore_permissions=True
            )
        email = self.make_throwaway_user(prefix, roles=(NO_RIGHTS_ROLE,))
        self.assertEqual(frappe.db.get_value("User", email, "user_type"), "System User")
        return email

    def track_test_files(self) -> None:
        """Note each File this test inserts, for ``delete_test_files`` and ``new_files``.

        Only the test's own: a File a user uploads to the site while the suite runs is theirs,
        and a snapshot of every File on the site took it too (#34606).
        """
        from frappe.core.doctype.file.file import File

        self.test_files = []
        after_insert = File.after_insert

        def noted(doc, *args, **kwargs):
            self.test_files.append(doc.name)
            return after_insert(doc, *args, **kwargs)

        patcher = patch.object(File, "after_insert", noted)
        patcher.start()
        self.addCleanup(patcher.stop)

    def new_files(self) -> set:
        """The Files this test inserted that are still there."""
        return {name for name in self.test_files if frappe.db.exists("File", name)}

    def delete_test_files(self) -> None:
        """Delete the Files this test inserted. The rollback removes their rows, not the files on disk."""
        for name in self.new_files():
            frappe.delete_doc("File", name, force=True, ignore_permissions=True)

    def run_retention_on(self, *sessions: str) -> int:
        """Chat retention's daily purge_old_sessions, which picks the ended sessions it purges,
        purging only ``sessions``: the site's real ones are not the test's to delete (#34606)."""
        from frappe_assistant_core.utils import import_retention

        purge = import_retention.purge

        def purge_only_these(names, *args, **kwargs):
            return purge([name for name in names if name in sessions], *args, **kwargs)

        with patch.object(import_retention, "purge", purge_only_these):
            return import_retention.purge_old_sessions()

    def assert_cannot(self, user: str, ptype: str, doctype: str, doc: str | None = None):
        """``user`` lacks ``ptype`` on ``doctype`` (or on the record ``doc``), by Frappe's own rules.

        A test that proves a refusal checks this first, so a role that quietly grants the right
        makes it fail instead of passing for another reason (#34412).
        """
        allowed = frappe.has_permission(doctype, ptype, doc=doc, user=user)
        self.assertFalse(allowed, f"{user} may {ptype} {doc or doctype}")

    def create_test_document(self, doctype, data):
        """Create a test document"""
        doc = frappe.get_doc(data)
        doc.doctype = doctype
        doc.name = f"TEST_{doc.name}" if hasattr(doc, "name") else None
        doc.insert(ignore_permissions=True)
        return doc

    def assert_success_response(self, response):
        """Assert that response indicates success"""
        self.assertIsInstance(response, dict)
        self.assertTrue(response.get("success"), f"Expected success=True, got: {response}")

    def assert_error_response(self, response, error_message=None):
        """Assert that response indicates error"""
        self.assertIsInstance(response, dict)
        self.assertFalse(response.get("success"), f"Expected success=False, got: {response}")

        if error_message:
            self.assertIn(error_message, response.get("error", ""))

    def assert_has_fields(self, data, required_fields):
        """Assert that data has all required fields"""
        for field in required_fields:
            self.assertIn(field, data, f"Missing required field: {field}")

    def mock_frappe_function(self, function_path, return_value=None, side_effect=None):
        """Helper to mock Frappe functions"""
        patcher = patch(function_path)
        mock = patcher.start()

        if return_value is not None:
            mock.return_value = return_value
        if side_effect is not None:
            mock.side_effect = side_effect

        return mock, patcher

    def simulate_user_context(self, user_email, roles=None):
        """Simulate user context for testing"""
        if roles is None:
            roles = ["System Manager"]

        with patch("frappe.session") as mock_session:
            mock_session.user = user_email
            with patch("frappe.get_roles", return_value=roles):
                yield

    def create_mock_data(self, count=10, prefix="TestDoc"):
        """Create mock data for testing"""
        return [
            {
                "name": f"{prefix}{i}",
                "title": f"Test Document {i}",
                "value": i * 10,
                "creation": f"2024-01-{i:02d}",
                "enabled": i % 2 == 0,
            }
            for i in range(1, count + 1)
        ]

    def assert_tool_response_structure(self, response):
        """Assert standard tool response structure"""
        self.assertIsInstance(response, dict)
        self.assertIn("success", response)

        if response.get("success"):
            # Success responses should not have error
            self.assertNotIn("error", response)
        else:
            # Error responses should have error message
            self.assertIn("error", response)
            self.assertIsInstance(response["error"], str)

    def measure_execution_time(self, func, *args, **kwargs):
        """Measure function execution time"""
        import time

        start_time = time.time()
        result = func(*args, **kwargs)
        execution_time = time.time() - start_time

        return result, execution_time

    def create_test_audit_log(self, tool_name="test_tool", status="Success"):
        """Create a test audit log entry"""
        audit_doc = frappe.get_doc(
            {
                "doctype": "Assistant Audit Log",
                "user": self.test_user,
                "tool_name": tool_name,
                "status": status,
                "operation_id": "TEST_OP_123",
                "execution_time": 1.5,
            }
        )
        audit_doc.insert(ignore_permissions=True)
        return audit_doc

    # NOTE: create_test_connection_log method removed as Assistant Connection Log no longer exists


class MockWebSocketConnection:
    """Mock WebSocket connection for testing"""

    def __init__(self, connection_id="test_conn", user="Administrator"):
        self.connection_id = connection_id
        self.user = user
        self.messages_sent = []
        self.is_closed = False

    async def send(self, message):
        """Mock send method"""
        self.messages_sent.append(message)

    async def close(self, code=None, reason=None):
        """Mock close method"""
        self.is_closed = True

    def is_open(self):
        """Check if connection is open"""
        return not self.is_closed


class TestDataBuilder:
    """Helper class to build test data"""

    @staticmethod
    def user_data(count=5):
        """Build user test data"""
        return [
            {
                "name": f"user{i}@test.com",
                "email": f"user{i}@test.com",
                "first_name": f"User{i}",
                "enabled": 1,
                "creation": f"2024-01-{i:02d}",
            }
            for i in range(1, count + 1)
        ]

    @staticmethod
    def sales_data(count=10):
        """Build sales test data"""
        return [
            {
                "name": f"SINV-{i:04d}",
                "customer": f"Customer {i}",
                "grand_total": 1000 + (i * 100),
                "posting_date": f"2024-01-{i:02d}",
                "status": "Paid" if i % 2 == 0 else "Draft",
            }
            for i in range(1, count + 1)
        ]

    @staticmethod
    def analytics_data(metrics=None):
        """Build analytics test data"""
        if metrics is None:
            metrics = ["cpu_usage", "memory_usage", "response_time"]

        import random

        return {
            metric: {
                "current": random.uniform(10, 90),
                "average": random.uniform(20, 70),
                "peak": random.uniform(70, 95),
            }
            for metric in metrics
        }
