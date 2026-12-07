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


"""run_as switches the user and puts the caller's whole request context back afterwards."""

import frappe

from frappe_assistant_core.tests.base_test import BaseAssistantTest
from frappe_assistant_core.utils.user_context import run_as

TEST_USER = "test1@example.com"


class TestRunAs(BaseAssistantTest):
    def setUp(self):
        if not frappe.db.exists("User", TEST_USER):
            frappe.get_doc(
                {"doctype": "User", "email": TEST_USER, "first_name": "Test One", "send_welcome_email": 0}
            ).insert(ignore_permissions=True)

        # A real Desk request carries a sid, session data and a form_dict; set_user wipes all three.
        self.original_user = frappe.session.user
        frappe.local.session.sid = "real-sid"
        frappe.local.session.data = frappe._dict(csrf_token="t")
        frappe.local.form_dict = frappe._dict(cmd="x")
        self.addCleanup(setattr, frappe.local.session, "user", self.original_user)

    def assert_context_restored(self):
        self.assertEqual(frappe.session.user, self.original_user)
        self.assertEqual(frappe.local.session.sid, "real-sid")
        self.assertEqual(frappe.local.session.data, frappe._dict(csrf_token="t"))
        self.assertEqual(frappe.local.form_dict, frappe._dict(cmd="x"))

    def test_runs_as_the_user(self):
        with run_as(TEST_USER):
            self.assertEqual(frappe.session.user, TEST_USER)

    def test_restores_the_whole_session(self):
        with run_as(TEST_USER):
            pass

        self.assert_context_restored()

    def test_restores_after_a_raise(self):
        with self.assertRaises(ValueError):
            with run_as(TEST_USER):
                raise ValueError("boom")

        self.assert_context_restored()
