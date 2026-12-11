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

"""compat.count_documents against the real database, on whichever Frappe version runs it.

list_documents reports it as total_count, so it must count only what the user may read (#189)
and count each record once when a filter joins a child table (#492).
"""

import frappe

from frappe_assistant_core.tests.base_test import BaseAssistantTest
from frappe_assistant_core.utils.compat import count_documents

RESTRICTED_USER = "fac-count-restricted@example.com"
ROLE_A = "_FAC Count Role A"
ROLE_B = "_FAC Count Role B"


class TestCountDocuments(BaseAssistantTest):
    @classmethod
    def setUpClass(cls):
        # Class-level: IntegrationTestCase rolls back once per class, not per test.
        super().setUpClass()
        # nosemgrep: frappe-setuser — tests run in an isolated transaction
        frappe.set_user("Administrator")
        for role in (ROLE_A, ROLE_B):
            if not frappe.db.exists("Role", role):
                frappe.get_doc({"doctype": "Role", "role_name": role, "desk_access": 1}).insert()
        if not frappe.db.exists("User", RESTRICTED_USER):
            frappe.get_doc(
                {
                    "doctype": "User",
                    "email": RESTRICTED_USER,
                    "first_name": "FAC Count",
                    "roles": [{"role": "System Manager"}],
                }
            ).insert(ignore_permissions=True)
        # A System Manager limited to one Role by a User Permission: the same shape as a user
        # restricted to one Company, which ToDo's read permission alone would not hide.
        frappe.get_doc(
            {
                "doctype": "User Permission",
                "user": RESTRICTED_USER,
                "allow": "Role",
                "for_value": ROLE_A,
                "apply_to_all_doctypes": 1,
            }
        ).insert()
        cls.todos = [
            frappe.get_doc({"doctype": "ToDo", "description": f"fac count test {role}", "role": role})
            .insert()
            .name
            for role in (ROLE_A, ROLE_B)
        ]

    def tearDown(self):
        # nosemgrep: frappe-setuser — tests run in an isolated transaction
        frappe.set_user("Administrator")
        super().tearDown()

    def test_counts_only_records_the_user_may_read(self):
        filters = {"name": ["in", self.todos]}
        self.assertEqual(count_documents("ToDo", filters), 2)

        # nosemgrep: frappe-setuser — tests run in an isolated transaction
        frappe.set_user(RESTRICTED_USER)
        self.assertEqual(count_documents("ToDo", filters), 1)

    def test_child_table_filter_counts_each_parent_once(self):
        # The user holds all three roles the filter names, so the join gives one user three rows.
        frappe.get_doc("User", RESTRICTED_USER).add_roles(ROLE_A, ROLE_B)
        filters = [
            ["name", "=", RESTRICTED_USER],
            ["Has Role", "role", "in", [ROLE_A, ROLE_B, "System Manager"]],
        ]
        self.assertEqual(count_documents("User", filters), 1)

    def test_no_match_counts_zero(self):
        self.assertEqual(count_documents("ToDo", {"name": "fac-count-test-no-such-todo"}), 0)
