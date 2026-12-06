# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""Tests for a FAC Page Group served as an app of its own, at /fac-app/group/<name>/."""

import hashlib
import hmac
import json
from unittest.mock import patch

import frappe
from frappe.utils import set_request
from frappe.utils.password import get_encryption_key
from frappe.website.serve import get_response

from frappe_assistant_core.api.fac_page_group import list_groups
from frappe_assistant_core.chat.page_app.access import (
    KEY_LENGTH,
    group_key,
    group_key_matches,
    group_pages,
    page_key,
)
from frappe_assistant_core.chat.page_app.manifest import app_path, group_manifest, keyed_path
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


def _boot(body: str) -> dict:
    return json.loads(body.split("window.fac_page_app = ", 1)[1].split(";</script>", 1)[0])


class TestGroupAppRenderer(PageAppTestCase):
    def setUp(self):
        super().setUp()
        # Production serves with developer mode off, where Frappe caches website 404s per URL.
        frappe.flags.force_website_cache = True
        self.addCleanup(setattr, frappe.flags, "force_website_cache", False)
        self.addCleanup(frappe.set_user, "Administrator")

    def fetch(self, path: str, user: str):
        # nosemgrep: frappe-setuser — the request is served as this user, as a logged-in browser's is
        frappe.set_user(user)
        set_request(method="GET", path=path)
        return get_response()

    def seller_and_group(self):
        seller = self.desk_user("seller", roles=("Sales User",))
        mine = _shared_page(roles=("Sales User",), title="Pipeline")
        secret = _shared_page(roles=("Accounts User",), title="Secret Margins", slug=f"secret-{mine}")
        return seller, mine, secret, _group([mine, secret], title="Sales")

    def refusal(self, response) -> tuple:
        return response.status_code, response.get_data(), response.headers.get("Cache-Control")

    def test_shell_lists_only_the_viewers_pages(self):
        seller, mine, secret, group = self.seller_and_group()
        response = self.fetch(app_path(group, "group"), seller)
        body = response.get_data(as_text=True)
        self.assertEqual(response.status_code, 200)
        boot = _boot(body)
        self.assertEqual(boot["kind"], "group")
        self.assertEqual(boot["name"], group)
        self.assertEqual(boot["title"], "Sales")
        self.assertEqual(boot["user"], seller)
        self.assertEqual(boot["pages"], [{"name": mine, "title": "Pipeline"}])
        self.assertNotIn("Secret Margins", body)
        self.assertNotIn(secret, body)
        self.assertIn("<title>Sales</title>", body)
        key = group_key(group)
        self.assertIn(f'href="{keyed_path(group, key, "manifest.webmanifest", "group")}"', body)

    def test_a_viewer_with_no_pages_is_refused_like_a_page(self):
        _seller, _mine, _secret, group = self.seller_and_group()
        stranger = self.desk_user("stranger", roles=("Projects User",))
        refused = self.fetch(app_path(group, "group"), stranger)
        missing_page = self.fetch(app_path("no-such-page"), stranger)
        self.assertEqual(refused.status_code, 404)
        self.assertEqual(self.refusal(refused), self.refusal(missing_page))

    def test_a_missing_group_is_refused(self):
        stranger = self.desk_user("stranger")
        self.assertEqual(self.fetch(app_path("no-such-group", "group"), stranger).status_code, 404)

    def test_guest_is_sent_to_log_in_and_back(self):
        _seller, _mine, _secret, group = self.seller_and_group()
        response = self.fetch(app_path(group, "group"), "Guest")
        self.assertEqual(response.status_code, 302)
        self.assertEqual(response.headers["Location"], f"/login?redirect-to=%2Ffac-app%2Fgroup%2F{group}%2F")

    def test_no_slash_redirects(self):
        seller, _mine, _secret, group = self.seller_and_group()
        response = self.fetch(f"/fac-app/group/{group}", seller)
        self.assertEqual(response.status_code, 301)
        self.assertEqual(response.headers["Location"], app_path(group, "group"))

    def test_keyed_manifest_and_icons_under_the_group_key(self):
        _seller, _mine, _secret, group = self.seller_and_group()
        _shared_page(slug=group)  # a page of the same name, whose key must not open the group's files
        key = group_key(group)
        manifest = self.fetch(keyed_path(group, key, "manifest.webmanifest", "group"), "Guest")
        self.assertEqual(manifest.status_code, 200)
        self.assertEqual(manifest.headers["Content-Type"], "application/manifest+json")
        self.assertEqual(json.loads(manifest.get_data())["scope"], app_path(group, "group"))
        icon = self.fetch(keyed_path(group, key, "icon-192.png", "group"), "Guest")
        self.assertEqual((icon.status_code, icon.headers["Content-Type"]), (200, "image/png"))
        wrong = self.fetch(keyed_path(group, page_key(group), "manifest.webmanifest", "group"), "Guest")
        self.assertEqual(wrong.status_code, 404)

    def test_a_viewer_without_a_seat_gets_no_ask_button(self):
        # Production: an ordinary Desk user is not seated in FAC Chat until an admin seats them.
        seller, _mine, _secret, group = self.seller_and_group()
        self.assertIs(
            _boot(self.fetch(app_path(group, "group"), seller).get_data(as_text=True))["can_chat"], False
        )

    def test_a_viewer_who_can_chat_gets_the_ask_button(self):
        seller, _mine, _secret, group = self.seller_and_group()
        # Seating needs a registered AR tenant, which a test site lacks; can_use is what seating sets.
        with patch(
            "frappe_assistant_core.chat.page_app.renderer.can_use_faco",
            autospec=True,
            return_value={"can_use": True},
        ):
            body = self.fetch(app_path(group, "group"), seller).get_data(as_text=True)
        self.assertIs(_boot(body)["can_chat"], True)

    def test_a_failing_chat_check_hides_the_button(self):
        seller, _mine, _secret, group = self.seller_and_group()
        with patch(
            "frappe_assistant_core.chat.page_app.renderer.can_use_faco",
            autospec=True,
            side_effect=RuntimeError,
        ):
            response = self.fetch(app_path(group, "group"), seller)
        self.assertEqual(response.status_code, 200)
        self.assertIs(_boot(response.get_data(as_text=True))["can_chat"], False)

    def test_page_boot_says_kind_page(self):
        seller, mine, _secret, _group_name = self.seller_and_group()
        self.assertEqual(_boot(self.fetch(app_path(mine), seller).get_data(as_text=True))["kind"], "page")


class TestListGroups(PageAppTestCase):
    def test_list_groups_shows_only_openable_groups(self):
        seller = self.desk_user("seller", roles=("Sales User",))
        sales = _group([_shared_page(roles=("Sales User",))], title="Sales")
        _group([_shared_page(roles=("Accounts User",))], title="Finance")
        # nosemgrep: frappe-setuser — Desk calls list_groups as the signed-in viewer
        frappe.set_user(seller)
        self.addCleanup(frappe.set_user, "Administrator")
        self.assertEqual(
            list_groups(), [{"name": sales, "title": "Sales", "app_url": f"/fac-app/group/{sales}/"}]
        )
