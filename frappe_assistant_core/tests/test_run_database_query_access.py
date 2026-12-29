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

"""run_database_query is for System Managers only and cannot read internal tables."""

import frappe

from frappe_assistant_core.core.tool_registry import get_tool_registry
from frappe_assistant_core.tests.base_test import BaseAssistantTest

NO_ROLE_USER = "fac-sandbox-norole@example.com"


class TestRunDatabaseQueryAccess(BaseAssistantTest):
    """run_database_query is System-Manager-only and cannot read internal tables."""

    def setUp(self):
        super().setUp()
        self.registry = get_tool_registry()
        if not frappe.db.exists("User", NO_ROLE_USER):
            frappe.get_doc(
                {
                    "doctype": "User",
                    "email": NO_ROLE_USER,
                    "first_name": "FAC No Role",
                    "send_welcome_email": 0,
                }
            ).insert(ignore_permissions=True)

    def test_declares_system_manager_only(self):
        tool = self.registry.get_tool("run_database_query")
        if tool is None:
            self.skipTest("run_database_query not available (data science plugin disabled)")
        self.assertEqual(tool.required_roles, ["System Manager"])

    def test_hidden_from_non_system_manager(self):
        if not self.registry.has_tool("run_database_query"):
            self.skipTest("run_database_query not available")
        # nosemgrep: frappe-setuser — tests run in an isolated transaction
        frappe.set_user(NO_ROLE_USER)
        try:
            names = {t["name"] for t in self.registry.get_available_tools(NO_ROLE_USER)}
        finally:
            # nosemgrep: frappe-setuser — tests run in an isolated transaction
            frappe.set_user("Administrator")
        self.assertNotIn("run_database_query", names)

    def test_execute_blocked_for_non_system_manager(self):
        if not self.registry.has_tool("run_database_query"):
            self.skipTest("run_database_query not available")
        # nosemgrep: frappe-setuser — tests run in an isolated transaction
        frappe.set_user(NO_ROLE_USER)
        try:
            with self.assertRaises(PermissionError):
                self.registry.execute_tool("run_database_query", {"query": "SELECT 1"})
        finally:
            # nosemgrep: frappe-setuser — tests run in an isolated transaction
            frappe.set_user("Administrator")

    def test_internal_tables_rejected(self):
        tool = self.registry.get_tool("run_database_query")
        if tool is None:
            self.skipTest("run_database_query not available")
        self.assertFalse(tool._validate_query_security("SELECT * FROM __Auth")["is_valid"])
        self.assertFalse(tool._validate_query_security("select name, pwd from `__Auth`")["is_valid"])
        self.assertTrue(tool._validate_query_security("SELECT name FROM `tabDocType` LIMIT 1")["is_valid"])

    def test_sql_rules_do_not_flag_normal_queries(self):
        tool = self.registry.get_tool("run_database_query")
        if tool is None:
            self.skipTest("run_database_query not available")
        valid = tool._validate_query_security
        self.assertTrue(valid("SELECT name FROM `tabItem` WHERE item_code LIKE '__A%'")["is_valid"])
        self.assertTrue(valid("SELECT SUM(actual_qty) AS __total FROM `tabBin`")["is_valid"])
        self.assertFalse(valid("SELECT name FROM `tabUser`, __Auth")["is_valid"])

    def test_internal_table_check_ignores_comment_and_join_tricks(self):
        tool = self.registry.get_tool("run_database_query")
        if tool is None:
            self.skipTest("run_database_query not available")
        valid = tool._validate_query_security
        for query in (
            "SELECT name/**/FROM/**/__Auth",
            "SELECT u.name FROM `tabUser` u STRAIGHT_JOIN __Auth a",
            "SELECT * FROM (__Auth)",
            "SELECT name, 1--1\nFROM __Auth",
            "SELECT name FROM `mydb`.`__Auth`",
        ):
            with self.subTest(query=query):
                self.assertFalse(valid(query)["is_valid"])
        self.assertTrue(
            valid("SELECT name FROM `tabToDo` WHERE description = 'it''s __x' -- note")["is_valid"]
        )

    def test_executable_comments_rejected(self):
        tool = self.registry.get_tool("run_database_query")
        if tool is None:
            self.skipTest("run_database_query not available")
        self.assertFalse(tool._validate_query_security("SELECT name FROM /*!`tabToDo` */")["is_valid"])
