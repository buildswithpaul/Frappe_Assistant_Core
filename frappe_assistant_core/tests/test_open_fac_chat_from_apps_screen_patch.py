# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""The v3_5.open_fac_chat_from_apps_screen patch: FAC's Desktop Icon opens FAC Chat."""

import unittest

import frappe

from frappe_assistant_core.patches.v3_5 import open_fac_chat_from_apps_screen as patch
from frappe_assistant_core.tests.base_test import BaseAssistantTest


@unittest.skipUnless(patch.has_app_icons(), "needs Frappe v16's app icons")
class TestOpenFacChatFromAppsScreenPatch(BaseAssistantTest):
    def setUp(self):
        super().setUp()
        from frappe.desk.doctype.desktop_icon.desktop_icon import create_desktop_icons_from_installed_apps

        # Frappe writes each app's icon at install; this site's may already exist.
        create_desktop_icons_from_installed_apps()
        self.icon = frappe.db.get_value(
            "Desktop Icon", {"app": "frappe_assistant_core", "icon_type": "App"}, "name"
        )
        self.assertTrue(self.icon)

    def link(self) -> str:
        return frappe.db.get_value("Desktop Icon", self.icon, "link")

    def test_an_icon_written_with_the_old_route_opens_fac_chat(self):
        for old in patch.OLD_ROUTES:
            with self.subTest(route=old):
                # A site installed before this change: Frappe wrote the hook's route of that time.
                frappe.db.set_value("Desktop Icon", self.icon, "link", old)
                patch.execute()
                self.assertEqual(self.link(), "/copilot")

    def test_a_link_an_admin_changed_is_left_alone(self):
        # An admin can edit a Desktop Icon's link in Desk.
        frappe.db.set_value("Desktop Icon", self.icon, "link", "/desk/fac-workspace")
        patch.execute()
        self.assertEqual(self.link(), "/desk/fac-workspace")
