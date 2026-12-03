# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""This site's own logo, resolved once on the server for the chip and the Connections row."""

import os
from unittest.mock import patch
from urllib.parse import urlsplit

import frappe

from frappe_assistant_core.chat.api.settings.access import can_use_faco
from frappe_assistant_core.chat.site_logo import FRAPPE_MARK, site_logo_url
from frappe_assistant_core.tests.base_test import BaseAssistantTest
from frappe_assistant_core.www.copilot import get_boot

NAVBAR = "Navbar Settings"
WEBSITE = "Website Settings"


class TestSiteLogo(BaseAssistantTest):
    def setUp(self):
        super().setUp()
        # Every test starts from a site whose admin has set no logo.
        frappe.db.set_single_value(NAVBAR, "app_logo", "")
        frappe.db.set_single_value(WEBSITE, "app_logo", "")

    def test_frappe_mark_is_an_asset_frappe_ships(self):
        # /assets/frappe/ is frappe/public/, so the fallback address must name a file that exists there.
        self.assertTrue(FRAPPE_MARK.startswith("/assets/frappe/"))
        path = frappe.get_app_path("frappe", "public", FRAPPE_MARK.removeprefix("/assets/frappe/"))
        self.assertTrue(os.path.isfile(path), path)

    def test_falls_back_to_the_frappe_mark(self):
        self.assertEqual(site_logo_url(), FRAPPE_MARK)

    def test_navbar_logo_wins_over_website_logo(self):
        # An administrator reaches this state by saving Navbar Settings and Website Settings.
        frappe.db.set_single_value(NAVBAR, "app_logo", "https://cdn.example.com/nav.png")
        frappe.db.set_single_value(WEBSITE, "app_logo", "https://cdn.example.com/web.png")
        self.assertEqual(site_logo_url(), "https://cdn.example.com/nav.png")

    def test_website_logo_is_used_when_navbar_has_none(self):
        # An administrator reaches this state by saving Website Settings.
        frappe.db.set_single_value(WEBSITE, "app_logo", "https://cdn.example.com/web.png")
        self.assertEqual(site_logo_url(), "https://cdn.example.com/web.png")

    def test_other_schemes_fall_through_to_the_next_source(self):
        # An administrator reaches this state by saving Navbar Settings with a pasted value.
        frappe.db.set_single_value(NAVBAR, "app_logo", "javascript:alert(1)")
        frappe.db.set_single_value(WEBSITE, "app_logo", "https://cdn.example.com/web.png")
        self.assertEqual(site_logo_url(), "https://cdn.example.com/web.png")
        frappe.db.set_single_value(WEBSITE, "app_logo", "data:image/png;base64,AAAA")
        self.assertEqual(site_logo_url(), FRAPPE_MARK)

    def test_relative_file_is_made_absolute(self):
        # An administrator reaches this state by attaching an image to Navbar Settings.
        frappe.db.set_single_value(NAVBAR, "app_logo", "/files/x.png")
        with patch.dict(frappe.conf, {"host_name": "http://erp.example.com"}):
            # An explicit http:// host_name is the admin's choice: get_url's answer, unchanged.
            self.assertEqual(site_logo_url(), frappe.utils.get_url("/files/x.png"))
            logo = urlsplit(site_logo_url())
            self.assertEqual((logo.scheme, logo.hostname), ("http", "erp.example.com"))

    def test_relative_file_upgrades_to_https_when_host_name_has_no_scheme(self):
        # An administrator reaches this state by attaching an image to Navbar Settings.
        frappe.db.set_single_value(NAVBAR, "app_logo", "/files/x.png")
        with patch.dict(frappe.conf, {"host_name": "erp.example.com"}):
            # get_url may add the dev server's port; the scheme and path are the rule.
            logo = urlsplit(site_logo_url())
            self.assertEqual((logo.scheme, logo.hostname), ("https", "erp.example.com"), logo)
            self.assertEqual(logo.path, "/files/x.png", logo)

    def test_localhost_host_name_without_scheme_stays_http(self):
        # An administrator reaches this state by attaching an image to Navbar Settings.
        frappe.db.set_single_value(NAVBAR, "app_logo", "/files/x.png")
        with patch.dict(frappe.conf, {"host_name": "localhost:8000"}):
            self.assertEqual(urlsplit(site_logo_url()).scheme, "http")

    def test_boot_and_access_gate_carry_the_logo(self):
        # An administrator reaches this state by saving Website Settings.
        frappe.db.set_single_value(WEBSITE, "app_logo", "https://cdn.example.com/web.png")
        self.assertEqual(get_boot()["site_logo"], "https://cdn.example.com/web.png")
        self.assertEqual(can_use_faco()["site_logo"], "https://cdn.example.com/web.png")

    def test_access_gate_carries_the_logo_when_chat_is_disabled_and_on_error(self):
        # Production reaches both: an administrator switches FAC Chat off; a check raises.
        with patch("frappe_assistant_core.chat.api.settings.access.is_chat_enabled", return_value=False):
            self.assertEqual(can_use_faco()["site_logo"], FRAPPE_MARK)
        # The error path logs the failure; Error Log is MyISAM and survives rollback, so keep it out.
        with (
            patch("frappe_assistant_core.chat.api.settings.access.is_chat_enabled", side_effect=RuntimeError),
            patch("frappe_assistant_core.chat.api.settings.access.frappe.log_error"),
        ):
            self.assertEqual(can_use_faco()["site_logo"], FRAPPE_MARK)

    def test_error_response_has_no_logo_when_the_lookup_itself_fails(self):
        # Production reaches this when the settings read raises while the access check is already failing.
        with (
            patch("frappe_assistant_core.chat.api.settings.access.is_chat_enabled", side_effect=RuntimeError),
            patch("frappe_assistant_core.chat.api.settings.access.site_logo_url", side_effect=RuntimeError),
            patch("frappe_assistant_core.chat.api.settings.access.frappe.log_error"),
        ):
            self.assertEqual(can_use_faco()["site_logo"], "")
