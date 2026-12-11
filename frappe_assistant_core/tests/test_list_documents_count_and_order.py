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
Regression tests for:
- Bug: total_count counted child rows, or failed, when a filter named a child-table field (#492).
- Bug: a failed count query must not break the listing.
- Bug: order_by="" passes empty string to frappe.get_list;
  "creation desc" hardcode overrides Frappe's own smart default ordering.
"""

from contextlib import ExitStack, contextmanager
from unittest.mock import patch

import frappe

from frappe_assistant_core.plugins.core.tools.list_documents import DocumentList
from frappe_assistant_core.tests.base_test import BaseAssistantTest


@contextmanager
def list_harness(submittable=False, rows=None, doctype="Customer"):
    """Minimal harness: mock permissions + frappe.get_list, yield the mock."""
    rows = rows if rows is not None else [{"name": "REC-0001"}]
    # Meta is built through frappe.get_all, which the get_list mock would hijack.
    # Warm the cache first, as production does, so the tool reads the real DocType.
    frappe.get_meta(doctype)
    with ExitStack() as stack:
        # frappe.get_meta and frappe.get_list are mocked globally here, which the field check
        # reads; test_query_field_access covers it against real meta.
        stack.enter_context(patch("frappe_assistant_core.core.field_access.check_query_fields"))
        stack.enter_context(
            patch(
                "frappe_assistant_core.core.security_config.validate_document_access",
                return_value={"success": True, "role": "Default"},
            )
        )
        stack.enter_context(
            patch(
                "frappe_assistant_core.core.security_config.filter_sensitive_fields",
                side_effect=lambda doc, *a, **kw: doc,
            )
        )
        stack.enter_context(
            patch(
                "frappe_assistant_core.plugins.core.tools.list_documents.is_submittable",
                return_value=submittable,
            )
        )
        stack.enter_context(
            patch(
                "frappe_assistant_core.plugins.core.tools.list_documents.count_documents",
                return_value=len(rows),
            )
        )
        gl = stack.enter_context(patch("frappe.get_list"))
        gl.side_effect = [rows]
        yield gl


class TestCountQueryFailure(BaseAssistantTest):
    """A count that raises is logged, and has_more falls back to whether the page was full.

    The count itself runs against the real database in test_count_documents.
    """

    def test_count_query_failure_logs_error_and_degrades_has_more_conservatively(self):
        """When count query fails, log error, set total_count=None, and degrade has_more to True for a full page."""
        tool = DocumentList()
        # Full page of 20 rows
        full_page = [{"name": f"REC-{i:04d}"} for i in range(20)]
        frappe.get_meta("Customer")  # warm Meta before the get_list mock, see list_harness
        with ExitStack() as stack:
            # frappe.get_meta and frappe.get_list are mocked globally here, which the field check
            # reads; test_query_field_access covers it against real meta.
            stack.enter_context(patch("frappe_assistant_core.core.field_access.check_query_fields"))
            stack.enter_context(
                patch(
                    "frappe_assistant_core.core.security_config.validate_document_access",
                    return_value={"success": True, "role": "Default"},
                )
            )
            stack.enter_context(
                patch(
                    "frappe_assistant_core.core.security_config.filter_sensitive_fields",
                    side_effect=lambda doc, *a, **kw: doc,
                )
            )
            stack.enter_context(
                patch(
                    "frappe_assistant_core.plugins.core.tools.list_documents.is_submittable",
                    return_value=False,
                )
            )
            log_error_mock = stack.enter_context(
                patch("frappe_assistant_core.plugins.core.tools.list_documents.frappe.log_error")
            )
            stack.enter_context(
                patch(
                    "frappe_assistant_core.plugins.core.tools.list_documents.count_documents",
                    side_effect=Exception("Database connection error"),
                )
            )
            gl = stack.enter_context(
                patch("frappe_assistant_core.plugins.core.tools.list_documents.frappe.get_list")
            )
            gl.side_effect = [full_page]

            result = tool.execute({"doctype": "Customer", "limit": 20})

            self.assertTrue(result.get("success"))
            self.assertIsNone(result.get("total_count"))
            # On a full page (20 >= limit), has_more must degrade conservatively to True
            self.assertTrue(result.get("has_more"))
            log_error_mock.assert_called_once()

    def test_count_query_failure_partial_page_has_more_false(self):
        """When count query fails on a partial page (< limit), has_more is False."""
        tool = DocumentList()
        partial_page = [{"name": f"REC-{i:04d}"} for i in range(5)]
        frappe.get_meta("Customer")  # warm Meta before the get_list mock, see list_harness
        with ExitStack() as stack:
            # frappe.get_meta and frappe.get_list are mocked globally here, which the field check
            # reads; test_query_field_access covers it against real meta.
            stack.enter_context(patch("frappe_assistant_core.core.field_access.check_query_fields"))
            stack.enter_context(
                patch(
                    "frappe_assistant_core.core.security_config.validate_document_access",
                    return_value={"success": True, "role": "Default"},
                )
            )
            stack.enter_context(
                patch(
                    "frappe_assistant_core.core.security_config.filter_sensitive_fields",
                    side_effect=lambda doc, *a, **kw: doc,
                )
            )
            stack.enter_context(
                patch(
                    "frappe_assistant_core.plugins.core.tools.list_documents.is_submittable",
                    return_value=False,
                )
            )
            stack.enter_context(
                patch("frappe_assistant_core.plugins.core.tools.list_documents.frappe.log_error")
            )
            stack.enter_context(
                patch(
                    "frappe_assistant_core.plugins.core.tools.list_documents.count_documents",
                    side_effect=Exception("Database connection error"),
                )
            )
            gl = stack.enter_context(
                patch("frappe_assistant_core.plugins.core.tools.list_documents.frappe.get_list")
            )
            gl.side_effect = [partial_page]

            result = tool.execute({"doctype": "Customer", "limit": 20})

            self.assertTrue(result.get("success"))
            self.assertIsNone(result.get("total_count"))
            # Partial page (5 < 20), has_more is False
            self.assertFalse(result.get("has_more"))


class TestOrderByBehaviour(BaseAssistantTest):
    """Bug B: empty/missing order_by must not override Frappe's default ordering.

    The old code hardcoded "creation desc", overriding Frappe's own smart default
    (idx desc, creation desc from list view config). Additionally, an empty string
    from API clients bypassed the default and caused potential SQL issues.
    """

    def test_empty_string_order_by_uses_frappe_default(self):
        """order_by='' must NOT reach frappe.get_list as empty string."""
        tool = DocumentList()
        with list_harness() as gl:
            tool.execute({"doctype": "Customer", "order_by": ""})
            actual = gl.call_args_list[0][1].get("order_by", "")
            self.assertNotEqual(
                actual,
                "",
                "Empty string order_by must be replaced with a valid default, "
                "not passed through as empty string to frappe.get_list.",
            )

    def test_omitted_order_by_resolves_doctype_default_with_name_tie_breaker(self):
        """Omitted order_by resolves to the DocType's sort plus a name tie-breaker.

        Pages are cut with LIMIT/OFFSET, so the order must be total for them to tile.
        """
        tool = DocumentList()
        with list_harness() as gl:
            tool.execute({"doctype": "Customer"})
            actual = gl.call_args_list[0][1].get("order_by", "")
            self.assertNotEqual(actual, "KEEP_DEFAULT_ORDERING")
            self.assertTrue(actual.endswith("`tabCustomer`.`name` asc"), f"got: {actual!r}")

    def test_explicit_order_by_is_honoured(self):
        """A non-empty order_by must still be passed through unchanged."""
        tool = DocumentList()
        with list_harness() as gl:
            tool.execute({"doctype": "Customer", "order_by": "modified desc"})
            actual = gl.call_args_list[0][1].get("order_by")
            self.assertEqual(actual, "modified desc, `tabCustomer`.`name` asc")

    def test_none_order_by_resolves_doctype_default_with_name_tie_breaker(self):
        """Explicitly passing order_by=None takes the same resolved default."""
        tool = DocumentList()
        with list_harness() as gl:
            tool.execute({"doctype": "Customer", "order_by": None})
            actual = gl.call_args_list[0][1].get("order_by", "")
            self.assertNotEqual(actual, "KEEP_DEFAULT_ORDERING")
            self.assertTrue(actual.endswith("`tabCustomer`.`name` asc"), f"got: {actual!r}")


class TestListDocumentsQuotedOrderBy(BaseAssistantTest):
    """Against the real query: Frappe rejects a quoted field, and the error never says why."""

    def test_order_by_wrapped_in_quotes_is_read_as_the_sort(self):
        # Claude Haiku sent order_by '"delivery_date asc"' and retried it three times.
        frappe.set_user("Administrator")
        for quoted in ('"creation desc"', "'creation desc'"):
            result = DocumentList().execute(
                {"doctype": "User", "fields": ["name"], "order_by": quoted, "limit": 2}
            )
            self.assertTrue(result["success"], result.get("error"))


class TestCountWithChildTableFilter(BaseAssistantTest):
    """A filter on a child-table field joins the child table into the count query (#492).

    On Frappe v15 the unqualified count(name) became ambiguous and total_count came back null;
    on v16 the count ran once per matching child row. Runs against the real database: the
    earlier count tests mock frappe.get_list, which is how both failures went unseen.
    """

    def setUp(self):
        super().setUp()
        # Two blocked modules on one profile give it two matching child rows, as a site
        # administrator gets by blocking several modules in the Module Profile form.
        for profile_name, modules in (("_Test 492 Two", ["Website", "Core"]), ("_Test 492 One", ["Website"])):
            frappe.get_doc(
                {
                    "doctype": "Module Profile",
                    "module_profile_name": profile_name,
                    "block_modules": [{"module": module} for module in modules],
                }
            ).insert()

    def test_total_count_counts_each_matching_parent_once(self):
        result = DocumentList().execute(
            {
                "doctype": "Module Profile",
                "filters": {
                    "module_profile_name": ["like", "_Test 492%"],
                    "block_modules.module": ["in", ["Website", "Core"]],
                },
            }
        )

        self.assertTrue(result.get("success"), result)
        self.assertEqual(result.get("total_count"), 2, result)
