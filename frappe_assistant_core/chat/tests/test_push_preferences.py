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

"""The two per-user notification switches that FAC Cloud pushes honour: billing alerts and news."""

from unittest.mock import patch

import frappe

from frappe_assistant_core.chat import push_relay
from frappe_assistant_core.chat.api import push as push_api
from frappe_assistant_core.chat.doctype.fac_chat_user_preferences.fac_chat_user_preferences import (
    FACChatUserPreferences,
)
from frappe_assistant_core.patches.v3_5 import switch_on_billing_push_alerts
from frappe_assistant_core.tests.base_test import BaseAssistantTest


class TestPushPreferences(BaseAssistantTest):
    def setUp(self):
        super().setUp()
        self.user = self._make_user("push-topics@example.com")
        # An admin switches chat on with toggle_chat; a fresh install (CI) has it off.
        chat_on = patch.object(push_api, "is_chat_enabled", autospec=True, return_value=True)
        chat_on.start()
        self.addCleanup(chat_on.stop)
        # The rollback is per class, so every test starts without a preferences row.
        frappe.db.delete("FAC Chat User Preferences", {"user": self.user})
        frappe.set_user(self.user)
        self.addCleanup(frappe.set_user, "Administrator")
        self.addCleanup(frappe.cache.delete_value, push_relay.ADMINS_CACHE_KEY)

    def _make_user(self, email):
        if not frappe.db.exists("User", email):
            frappe.get_doc(
                {"doctype": "User", "email": email, "first_name": "Topics", "send_welcome_email": 0}
            ).insert(ignore_permissions=True)
        return email

    def _prefs(self):
        return FACChatUserPreferences.get_or_create_preferences(self.user)

    def test_topics_default_billing_on_news_off(self):
        prefs = self._prefs()
        self.assertEqual((prefs.push_billing, prefs.push_news), (1, 0))
        status = push_api.get_push_status()
        self.assertTrue(status["billing"])
        self.assertFalse(status["news"])

    def test_update_topics_saves_only_passed(self):
        self._prefs()
        result = push_api.update_push_topics(news=True)
        self.assertEqual(result, {"billing": True, "news": True, "show_billing": False})
        result = push_api.update_push_topics(billing=False)
        self.assertEqual(result["billing"], False)
        self.assertEqual(result["news"], True)
        prefs = self._prefs()
        self.assertEqual((prefs.push_billing, prefs.push_news), (0, 1))

    def test_update_topics_with_nothing_passed_changes_nothing(self):
        self._prefs()
        self.assertEqual(push_api.update_push_topics()["billing"], True)

    def test_guest_cannot_update_topics(self):
        frappe.set_user("Guest")
        with self.assertRaises(frappe.PermissionError):
            push_api.update_push_topics(news=True)

    def test_show_billing_only_for_cloud_admins(self):
        self.assertFalse(push_api.get_push_status()["show_billing"])
        # Production fills this from each pending_push reply (the tenant's AR admins).
        frappe.cache.set_value(push_relay.ADMINS_CACHE_KEY, [self.user])
        self.assertTrue(push_api.get_push_status()["show_billing"])
        frappe.cache.set_value(push_relay.ADMINS_CACHE_KEY, ["someone-else@example.com"])
        self.assertFalse(push_api.get_push_status()["show_billing"])

    def test_cloud_follows_registration_status(self):
        # Registration sets this when FAC Cloud confirms the site; the field is read-only in the UI.
        for status, expected in (("Registered", True), ("Not Registered", False)):
            frappe.db.set_single_value("FAC Chat Settings", "registration_status", status)
            self.assertIs(push_api.get_push_status()["cloud"], expected)

    def test_existing_preferences_rows_get_billing_on(self):
        prefs = self._prefs()
        # A row saved before the field existed reads 0: Frappe applies a default to new rows only.
        frappe.db.set_value("FAC Chat User Preferences", prefs.name, "push_billing", 0)
        switch_on_billing_push_alerts.execute()
        self.assertEqual(frappe.db.get_value("FAC Chat User Preferences", prefs.name, "push_billing"), 1)
