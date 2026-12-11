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
Tests for Assistant Audit Log status classification and field capture.

These tests exercise BaseTool._safe_execute directly via a minimal in-memory
tool subclass, so they do not depend on any specific plugin being loaded.
"""

from typing import Any, Dict
from unittest.mock import patch

import frappe

from frappe_assistant_core.core.base_tool import BaseTool
from frappe_assistant_core.tests.base_test import BaseAssistantTest

_TEST_TOOL_NAME = "test_audit_tool"


class _ToolBase(BaseTool):
    """Minimal concrete BaseTool used only in these tests."""

    def __init__(self, executor=None):
        super().__init__()
        self.name = _TEST_TOOL_NAME
        self.description = "Test tool"
        self.inputSchema = {"type": "object", "properties": {}}
        self.requires_permission = None  # skip the DocType permission check
        self.source_app = "frappe_assistant_core"
        self._executor = executor

    def execute(self, arguments: Dict[str, Any]) -> Any:
        return self._executor(arguments)


def _fetch_latest_audit_row(tool_name: str) -> Dict[str, Any]:
    rows = frappe.get_all(
        "Assistant Audit Log",
        filters={"tool_name": tool_name},
        fields=[
            "name",
            "status",
            "error_type",
            "error_message",
            "traceback",
            "source_app",
            "session_id",
            "client_id",
            "output_truncated",
        ],
        order_by="creation desc",
        limit=1,
    )
    assert rows, f"No audit row found for tool {tool_name}"
    return rows[0]


def _delete_test_rows(tool_name: str):
    frappe.db.delete("Assistant Audit Log", {"tool_name": tool_name})


class TestAuditLogStatusClassification(BaseAssistantTest):
    """A tool call's audit status must reflect what actually happened."""

    def setUp(self):
        super().setUp()
        _delete_test_rows(_TEST_TOOL_NAME)

    def test_successful_execution_logs_success(self):
        tool = _ToolBase(executor=lambda arguments: {"items": [1, 2, 3]})
        response = tool._safe_execute({})

        self.assertTrue(response["success"])
        row = _fetch_latest_audit_row(_TEST_TOOL_NAME)
        self.assertEqual(row["status"], "Success")
        self.assertIsNone(row["error_type"])
        self.assertIsNone(row["error_message"])

    def test_tool_reported_failure_logs_error(self):
        """A tool returning {"success": False, ...} was previously logged as
        Success. It must now be logged as Error with ToolReportedError type."""

        def executor(arguments):
            return {"success": False, "error": "file not found"}

        tool = _ToolBase(executor=executor)
        response = tool._safe_execute({})

        self.assertFalse(response["success"])
        self.assertEqual(response["error_type"], "ToolReportedError")

        row = _fetch_latest_audit_row(_TEST_TOOL_NAME)
        self.assertEqual(row["status"], "Error")
        self.assertEqual(row["error_type"], "ToolReportedError")
        self.assertIn("file not found", row["error_message"] or "")

    def test_permission_error_logs_permission_denied(self):
        def executor(arguments):
            raise frappe.PermissionError("no access")

        tool = _ToolBase(executor=executor)
        tool._safe_execute({})

        row = _fetch_latest_audit_row(_TEST_TOOL_NAME)
        self.assertEqual(row["status"], "Permission Denied")
        self.assertEqual(row["error_type"], "PermissionError")

    def test_permission_error_without_a_message_reports_the_frappe_reason(self):
        """A bare PermissionError reports Frappe's reason instead of an empty string.

        Frappe keeps the reason, as HTML, in frappe.flags.error_message. The
        response, the audit row and the Error Log must all carry it."""
        frappe.flags.error_message = "You need the 'create' permission on <b>ToDo</b> to perform this action."
        self.addCleanup(lambda: frappe.flags.pop("error_message", None))
        reason = "You need the 'create' permission on ToDo to perform this action."

        def executor(arguments):
            raise frappe.PermissionError

        tool = _ToolBase(executor=executor)
        with patch("frappe.log_error") as log_error:
            response = tool._safe_execute({})

        self.assertEqual(response["error"], reason)
        self.assertEqual(_fetch_latest_audit_row(_TEST_TOOL_NAME)["error_message"], reason)
        self.assertTrue(log_error.call_args.kwargs["message"].endswith(reason))

    def test_permission_error_with_no_reason_at_all_is_still_reported(self):
        frappe.flags.pop("error_message", None)

        def executor(arguments):
            raise frappe.PermissionError()

        tool = _ToolBase(executor=executor)
        with patch("frappe.log_error") as log_error:
            response = tool._safe_execute({})

        self.assertEqual(response["error"], "PermissionError")
        self.assertEqual(_fetch_latest_audit_row(_TEST_TOOL_NAME)["error_message"], "PermissionError")
        self.assertTrue(log_error.call_args.kwargs["message"].endswith("PermissionError"))

    def test_uncaught_exception_logs_error_with_traceback(self):
        def executor(arguments):
            raise RuntimeError("boom")

        tool = _ToolBase(executor=executor)
        tool._safe_execute({})

        row = _fetch_latest_audit_row(_TEST_TOOL_NAME)
        self.assertEqual(row["status"], "Error")
        self.assertEqual(row["error_type"], "ExecutionError")
        self.assertTrue(row["traceback"], "traceback must be captured on exception path")
        self.assertIn("RuntimeError", row["traceback"])

    def test_timeout_error_logs_timeout(self):
        def executor(arguments):
            raise TimeoutError("tool timed out")

        tool = _ToolBase(executor=executor)
        tool._safe_execute({})

        row = _fetch_latest_audit_row(_TEST_TOOL_NAME)
        self.assertEqual(row["status"], "Timeout")
        self.assertEqual(row["error_type"], "Timeout")


class TestAuditLogFieldCapture(BaseAssistantTest):
    """New audit columns must actually be populated end-to-end."""

    def setUp(self):
        super().setUp()
        _delete_test_rows(_TEST_TOOL_NAME)

    def test_source_app_is_written(self):
        tool = _ToolBase(executor=lambda arguments: {"ok": True})
        tool._safe_execute({})

        row = _fetch_latest_audit_row(_TEST_TOOL_NAME)
        self.assertEqual(row["source_app"], "frappe_assistant_core")

    def test_session_and_client_ids_from_frappe_local(self):
        frappe.local.assistant_session_id = "session-abc"
        frappe.local.assistant_client_id = "claude-desktop-test"
        try:
            tool = _ToolBase(executor=lambda arguments: {"ok": True})
            tool._safe_execute({})

            row = _fetch_latest_audit_row(_TEST_TOOL_NAME)
            self.assertEqual(row["session_id"], "session-abc")
            self.assertEqual(row["client_id"], "claude-desktop-test")
        finally:
            # Don't bleed state into other tests
            frappe.local.assistant_session_id = None
            frappe.local.assistant_client_id = None

    def test_large_output_is_truncated_and_flagged(self):
        # BaseTool._sanitize_data clips long values under common keys, so
        # build a payload that survives sanitization but still exceeds the
        # 50KB sink cap. Many small items under an unrecognised key works.
        big_payload = {f"item_{i}": "padding" * 200 for i in range(60)}

        tool = _ToolBase(executor=lambda arguments: big_payload)
        tool._safe_execute({})

        row = _fetch_latest_audit_row(_TEST_TOOL_NAME)
        self.assertEqual(row["output_truncated"], 1)


class TestAuditOptOut(BaseAssistantTest):
    """A tool that opts out of auditing writes no row; every other tool still does."""

    def setUp(self):
        super().setUp()
        _delete_test_rows(_TEST_TOOL_NAME)

    def _rows(self, tool_name: str) -> int:
        return frappe.db.count("Assistant Audit Log", {"tool_name": tool_name})

    def test_a_tool_that_opts_out_writes_no_row(self):
        tool = _ToolBase(executor=lambda arguments: {"ok": True})
        tool.audit_executions = False
        self.assertTrue(tool._safe_execute({})["success"])
        self.assertEqual(self._rows(_TEST_TOOL_NAME), 0)

    def test_the_hidden_customisation_checks_write_no_row(self):
        from frappe_assistant_core.plugins.faco.tools.check_build_plan import CheckBuildPlan
        from frappe_assistant_core.plugins.faco.tools.customisation_impact import CustomisationImpact

        calls = (
            (
                CustomisationImpact(),
                {
                    "tool_name": "update_document",
                    "tool_input": {"doctype": "Server Script", "name": "x", "data": {"script": "secret"}},
                },
            ),
            (CheckBuildPlan(), {"changes": [{"doctype": "Server Script", "action": "create", "name": "x"}]}),
        )
        for tool, arguments in calls:
            with self.subTest(tool=tool.name):
                frappe.db.delete("Assistant Audit Log", {"tool_name": tool.name})
                self.assertTrue(tool._safe_execute(arguments)["success"])
                self.assertEqual(self._rows(tool.name), 0)


class TestAuditSinkSanitization(BaseAssistantTest):
    """The sink defensively redacts sensitive keys even if the caller forgot."""

    def test_sink_redacts_sensitive_keys(self):
        from frappe_assistant_core.utils.audit_trail import log_tool_execution

        tool_name = "test_audit_sanitization"
        _delete_test_rows(tool_name)

        log_tool_execution(
            tool_name=tool_name,
            user=frappe.session.user,
            arguments={"password": "hunter2", "doctype": "ToDo"},
            status="Success",
            execution_time=0.01,
            source_app="frappe_assistant_core",
        )

        row = frappe.get_all(
            "Assistant Audit Log",
            filters={"tool_name": tool_name},
            fields=["input_data"],
            order_by="creation desc",
            limit=1,
        )[0]
        self.assertIn("REDACTED", row["input_data"])
        self.assertNotIn("hunter2", row["input_data"])

    def test_invalid_status_is_coerced_to_error(self):
        from frappe_assistant_core.utils.audit_trail import log_tool_execution

        tool_name = "test_audit_invalid_status"
        _delete_test_rows(tool_name)

        log_tool_execution(
            tool_name=tool_name,
            user=frappe.session.user,
            arguments={},
            status="Failed",  # legacy value, not in the Select enum
            execution_time=0.0,
            source_app="frappe_assistant_core",
        )

        row = frappe.get_all(
            "Assistant Audit Log",
            filters={"tool_name": tool_name},
            fields=["status"],
            order_by="creation desc",
            limit=1,
        )[0]
        self.assertEqual(row["status"], "Error")


class TestAuditTarget(BaseAssistantTest):
    """target_doctype and target_name say what a call wrote, for one record or a list (#34396)."""

    _TOOL = "test_audit_target"

    def _target(self, arguments):
        from frappe_assistant_core.utils.audit_trail import log_tool_execution

        _delete_test_rows(self._TOOL)
        log_tool_execution(
            tool_name=self._TOOL,
            user=frappe.session.user,
            arguments=arguments,
            status="Success",
            execution_time=0.01,
            source_app="frappe_assistant_core",
        )
        rows = frappe.get_all(
            "Assistant Audit Log",
            filters={"tool_name": self._TOOL},
            fields=["target_doctype", "target_name"],
        )
        self.assertEqual(len(rows), 1, "the audit row wasn't written")
        return rows[0]["target_doctype"], rows[0]["target_name"]

    def test_a_list_call_records_its_doctypes_as_the_target(self):
        documents = [
            {"doctype": "ToDo", "data": {}},
            {"doctype": "Note", "data": {}},
            {"doctype": "ToDo", "data": {}},
        ]

        self.assertEqual(self._target({"documents": documents}), ("ToDo, Note", None))
        # A list of one named record names it.
        one = [{"doctype": "ToDo", "name": "TODO-1", "data": {}}]
        self.assertEqual(self._target({"documents": one}), ("ToDo", "TODO-1"))

    def test_a_long_list_of_doctypes_fits_the_target_field(self):
        documents = [{"doctype": f"Some Long DocType Name {i}", "data": {}} for i in range(40)]

        target_doctype, _name = self._target({"documents": documents})

        self.assertLessEqual(len(target_doctype), 140)
        self.assertTrue(target_doctype.startswith("Some Long DocType Name 0, "), target_doctype)
        self.assertIn("more", target_doctype)  # says the list goes on

    def test_a_single_record_call_still_records_its_doctype_and_name(self):
        self.assertEqual(self._target({"doctype": "ToDo", "name": "TODO-1", "data": {}}), ("ToDo", "TODO-1"))
        self.assertEqual(self._target({"doctype": "ToDo", "data": {}}), ("ToDo", None))

    def test_a_name_only_call_still_records_its_name(self):
        # Tools like get_insights_chart pass a name and no doctype or list.
        self.assertEqual(self._target({"name": "X"}), (None, "X"))


class TestSensitiveKeyMatcher(BaseAssistantTest):
    """_is_sensitive_key redacts credentials but preserves token-count metrics.

    Earlier versions used a substring blocklist that included ``token``, which
    over-redacted ``input_tokens`` / ``output_tokens`` / ``total_tokens`` in
    audit output_data — the regex-backed matcher fixes that without weakening
    redaction of access_token / refresh_token / jwt_token / bearer_token.
    """

    def test_credential_keys_are_redacted(self):
        from frappe_assistant_core.core.base_tool import _is_sensitive_key

        for key in [
            "password",
            "old_password",
            "api_key",
            "apiKey",
            "claude_api_key",
            "secret",
            "auth_header",
            "token",
            "access_token",
            "refresh_token",
            "jwt_token",
            "bearer_token",
        ]:
            self.assertTrue(_is_sensitive_key(key), f"{key} should be flagged sensitive")

    def test_token_count_metrics_are_not_redacted(self):
        from frappe_assistant_core.core.base_tool import _is_sensitive_key

        for key in ["input_tokens", "output_tokens", "total_tokens", "tokens_used"]:
            self.assertFalse(_is_sensitive_key(key), f"{key} must not be redacted")

    def test_unrelated_keys_are_not_redacted(self):
        from frappe_assistant_core.core.base_tool import _is_sensitive_key

        for key in ["model", "content", "file_url", "ocr_backend"]:
            self.assertFalse(_is_sensitive_key(key))

    def test_non_string_keys_return_false(self):
        from frappe_assistant_core.core.base_tool import _is_sensitive_key

        # Defensive: integer/None keys must not crash the matcher.
        self.assertFalse(_is_sensitive_key(None))
        self.assertFalse(_is_sensitive_key(42))


class TestExceptionMessage(BaseAssistantTest):
    """exception_message never returns an empty string for an exception.

    Frappe raises a bare ``frappe.PermissionError`` for a document-level denial
    and stores the reason, as HTML, in ``frappe.flags.error_message``.
    """

    def setUp(self):
        super().setUp()
        frappe.flags.pop("error_message", None)
        self.addCleanup(lambda: frappe.flags.pop("error_message", None))

    def test_the_exception_text_wins(self):
        from frappe_assistant_core.core.base_tool import exception_message

        frappe.flags.error_message = "from the flag"

        self.assertEqual(exception_message(ValueError("own text"), "fallback"), "own text")

    def test_the_frappe_reason_is_used_with_its_markup_stripped(self):
        from frappe_assistant_core.core.base_tool import exception_message

        frappe.flags.error_message = "You need <b>write</b> permission on <b>ToDo</b>"

        self.assertEqual(exception_message(frappe.PermissionError()), "You need write permission on ToDo")

    def test_whitespace_left_by_the_markup_is_collapsed(self):
        from frappe_assistant_core.core.base_tool import exception_message

        # Frappe leaves a double space when the document has no name yet.
        frappe.flags.error_message = (
            "You need the 'create' permission on <b>ToDo</b>  to perform this action."
        )

        self.assertEqual(
            exception_message(frappe.PermissionError()),
            "You need the 'create' permission on ToDo to perform this action.",
        )

    def test_a_reason_that_is_only_markup_counts_as_missing(self):
        from frappe_assistant_core.core.base_tool import exception_message

        frappe.flags.error_message = "<b> </b>"

        self.assertEqual(exception_message(frappe.PermissionError(), "fallback"), "fallback")

    def test_the_fallback_comes_before_the_class_name(self):
        from frappe_assistant_core.core.base_tool import exception_message

        self.assertEqual(
            exception_message(frappe.PermissionError(), "Insufficient permission"), "Insufficient permission"
        )
        self.assertEqual(exception_message(frappe.PermissionError()), "PermissionError")


class TestAuditLogAccessByRole(BaseAssistantTest):
    """Who may open the Assistant Audit Log, as its DocType permissions decide."""

    def setUp(self):
        super().setUp()
        from frappe_assistant_core.utils.audit_trail import log_tool_execution

        log_tool_execution(_TEST_TOOL_NAME, "Administrator", {}, "Success", 0.1)
        self.row = _fetch_latest_audit_row(_TEST_TOOL_NAME)["name"]

    def tearDown(self):
        frappe.set_user("Administrator")
        _delete_test_rows(_TEST_TOOL_NAME)
        super().tearDown()

    def _as(self, role: str) -> None:
        user = self.make_throwaway_user(role.lower().replace(" ", "-"), roles=(role,))
        frappe.set_user(user)

    def test_assistant_admin_lists_every_row(self):
        self._as("Assistant Admin")
        with self.enforce_only_for_checks():
            names = frappe.get_list("Assistant Audit Log", pluck="name", limit=0)

        self.assertIn(self.row, names)

    def test_assistant_admin_cannot_change_or_delete_a_row(self):
        self._as("Assistant Admin")
        with self.enforce_only_for_checks():
            self.assertFalse(frappe.has_permission("Assistant Audit Log", "write", self.row))
            with self.assertRaises(frappe.PermissionError):
                frappe.delete_doc("Assistant Audit Log", self.row)

    def test_assistant_user_still_cannot_list_rows(self):
        self._as("Assistant User")
        with self.enforce_only_for_checks(), self.assertRaises(frappe.PermissionError):
            frappe.get_list("Assistant Audit Log", pluck="name", limit=0)
