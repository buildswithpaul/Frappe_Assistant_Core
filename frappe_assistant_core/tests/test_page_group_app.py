# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""Tests for a FAC Page Group served as an app of its own, at /fac-app/group/<name>/."""

import hashlib
import hmac

import frappe
from frappe.utils.password import get_encryption_key

from frappe_assistant_core.chat.page_app.access import (
    KEY_LENGTH,
    group_key,
    group_key_matches,
    group_pages,
    page_key,
)
from frappe_assistant_core.chat.page_app.manifest import group_manifest
from frappe_assistant_core.tests.test_fac_page_group import _group
from frappe_assistant_core.tests.test_page_app import PageAppTestCase, _shared_page


class TestGroupAccess(PageAppTestCase):
    def test_group_pages_keeps_order_and_only_the_viewers_pages(self):
        first = _shared_page(roles=("Sales User",), title="Pipeline")
        hidden = _shared_page(roles=("Accounts User",), title="Margins")
        last = _shared_page(roles=("Sales User",), title="Customers")
        group = _group([first, hidden, last])
        viewer = self.desk_user("seller", roles=("Sales User",))
        self.assertEqual(
            group_pages(group, viewer),
            [{"name": first, "title": "Pipeline"}, {"name": last, "title": "Customers"}],
        )

    def test_a_page_made_personal_again_drops_out_even_for_its_owner(self):
        owner = self.desk_user("admin", roles=("System Manager",))
        # nosemgrep: frappe-setuser — the System Manager shares, groups, then unshares the page
        frappe.set_user(owner)
        page = _shared_page(roles=("System Manager",))
        other = _shared_page(roles=("System Manager",))
        group = _group([page, other])
        doc = frappe.get_doc("FAC Page", page)
        doc.visibility = "Only me"
        doc.save()
        # nosemgrep: frappe-setuser — back to the test's own user
        frappe.set_user("Administrator")
        self.assertEqual(frappe.db.get_value("FAC Page", page, "name"), page)
        self.assertEqual([p["name"] for p in group_pages(group, owner)], [other])

    def test_an_unpublished_page_drops_out(self):
        page, other = _shared_page(roles=("Sales User",)), _shared_page(roles=("Sales User",))
        group = _group([page, other])
        frappe.db.set_value("FAC Page", page, "published", 0)
        viewer = self.desk_user("seller", roles=("Sales User",))
        self.assertEqual([p["name"] for p in group_pages(group, viewer)], [other])

    def test_a_website_user_gets_no_pages(self):
        group = _group([_shared_page(roles=("Sales User",))])
        visitor = self.make_throwaway_user("visitor", roles=("Sales User",))
        # Production: a portal sign-up is a Website User; a role row alone doesn't make it a Desk user.
        frappe.db.set_value("User", visitor, "user_type", "Website User")
        self.assertEqual(group_pages(group, visitor), [])

    def test_a_missing_group_gets_no_pages(self):
        self.assertEqual(group_pages("no-such-group", "Administrator"), [])


class TestGroupKey(PageAppTestCase):
    def test_group_key_is_not_the_page_key(self):
        slug = f"same-{frappe.generate_hash(length=8).lower()}"
        _shared_page(slug=slug)
        _group([slug], slug=slug)
        self.assertNotEqual(group_key(slug), page_key(slug))
        self.assertTrue(group_key_matches(slug, group_key(slug)))
        self.assertFalse(group_key_matches(slug, page_key(slug)))

    def test_page_key_is_unchanged(self):
        name = _shared_page()
        creation = frappe.db.get_value("FAC Page", name, "creation")
        expected = hmac.new(
            get_encryption_key().encode(), f"{name}\n{creation}".encode(), hashlib.sha256
        ).hexdigest()[:KEY_LENGTH]
        self.assertEqual(page_key(name), expected)

    def test_group_key_message_is_marked_as_a_group(self):
        # A page and a group with the same name and creation must still differ, so the prefix is pinned.
        name = _group([_shared_page()])
        creation = frappe.db.get_value("FAC Page Group", name, "creation")
        expected = hmac.new(
            get_encryption_key().encode(), f"group\n{name}\n{creation}".encode(), hashlib.sha256
        ).hexdigest()[:KEY_LENGTH]
        self.assertEqual(group_key(name), expected)

    def test_a_missing_group_has_no_key(self):
        self.assertIsNone(group_key("no-such-group"))
        self.assertFalse(group_key_matches("no-such-group", "0" * KEY_LENGTH))

    def test_group_manifest_scope_and_no_description(self):
        group = _group([_shared_page()], title="Sales")
        manifest = group_manifest(group, "light")
        address = f"/fac-app/group/{group}/"
        self.assertEqual((manifest["id"], manifest["start_url"], manifest["scope"]), (address,) * 3)
        self.assertEqual(manifest["name"], "Sales")
        self.assertNotIn("description", manifest)
        for icon in manifest["icons"]:
            self.assertTrue(icon["src"].startswith(f"{address}{group_key(group)}/"))
