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
An Assistant User or Default user finds only their own User record, through every read tool.

list_documents narrowed User to the caller's own record; search_documents did not, so a site
that lets such a role read User exposed every other user through search.
"""

import json

import frappe

from frappe_assistant_core.plugins.core.tools.list_documents import DocumentList
from frappe_assistant_core.plugins.core.tools.search_tools import SearchTools
from frappe_assistant_core.tests.base_test import BaseAssistantTest

OWN = "fac.selfscope.own@example.com"
OTHER = "fac.selfscope.other@example.com"
MANAGER = "fac.selfscope.manager@example.com"
NAME = "Zqxselfscope"
SAVEPOINT = "fac_user_self_scope"


class TestUserSelfScope(BaseAssistantTest):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        for email, role in ((OWN, "Assistant User"), (OTHER, "Assistant User"), (MANAGER, "System Manager")):
            if not frappe.db.exists("User", email):
                frappe.get_doc(
                    {
                        "doctype": "User",
                        "email": email,
                        "first_name": NAME,
                        "user_type": "System User",
                        "enabled": 1,
                        "send_welcome_email": 0,
                        "roles": [{"role": role}],
                    }
                ).insert(ignore_permissions=True)

    def setUp(self):
        super().setUp()
        frappe.db.savepoint(SAVEPOINT)
        # Stock Frappe lets only System Manager read User; a site that wants its assistant users
        # to look up colleagues adds this rule in Role Permission Manager.
        frappe.permissions.add_permission("User", "Assistant User", 0)
        frappe.clear_cache(doctype="User")

    def tearDown(self):
        # nosemgrep: frappe-setuser — tests run in an isolated transaction
        frappe.set_user("Administrator")
        frappe.db.rollback(save_point=SAVEPOINT)
        frappe.clear_cache(doctype="User")
        super().tearDown()

    def as_user(self, user=OWN):
        # nosemgrep: frappe-setuser — tests run in an isolated transaction
        frappe.set_user(user)

    def test_doctype_search_finds_only_the_callers_own_user(self):
        self.as_user()
        result = SearchTools.search_doctype("User", NAME)
        self.assertTrue(result.get("success"), result)
        self.assertEqual([row["name"] for row in result["results"]], [OWN])

    def test_doctype_search_by_filters_alone_finds_only_the_callers_own_user(self):
        self.as_user()
        result = SearchTools.search_doctype("User", "", filters={"first_name": NAME})
        self.assertTrue(result.get("success"), result)
        self.assertEqual([row["name"] for row in result["results"]], [OWN])

    def test_link_search_finds_only_the_callers_own_user(self):
        self.as_user()
        result = SearchTools.search_link("User", NAME)
        self.assertTrue(result.get("success"), result)
        self.assertNotIn(OTHER, json.dumps(result["results"], default=str))
        self.assertIn(OWN, json.dumps(result["results"], default=str))

    def test_a_system_manager_still_finds_other_users(self):
        self.as_user(MANAGER)
        result = SearchTools.search_doctype("User", NAME)
        self.assertTrue(result.get("success"), result)
        self.assertIn(OTHER, [row["name"] for row in result["results"]])

    def test_list_documents_scopes_list_style_filters_too(self):
        self.as_user()
        result = DocumentList().execute(
            {"doctype": "User", "filters": [["User", "first_name", "=", NAME]], "fields": ["name"]}
        )
        self.assertTrue(result.get("success"), result)
        self.assertEqual([row["name"] for row in result["data"]], [OWN])
