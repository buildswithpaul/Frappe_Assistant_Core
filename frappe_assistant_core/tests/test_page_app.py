# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""Tests for installing a FAC Page as an app of its own, at /fac-app/page/<name>/."""

import io

import frappe
from PIL import Image

from frappe_assistant_core.chat.page_app.access import installable, key_matches, page_key
from frappe_assistant_core.chat.page_app.icons import PALETTE, icon_colour, icon_png, initials
from frappe_assistant_core.chat.page_app.manifest import app_path, keyed_path, page_manifest
from frappe_assistant_core.tests.base_test import BaseAssistantTest


def _shared_page(published: int = 1, roles: tuple = (), **overrides) -> str:
    """A Shared FAC Page, as a System Manager's share-and-publish leaves it."""
    doc = frappe.get_doc(
        {
            "doctype": "FAC Page",
            "title": overrides.pop("title", "Monday review"),
            "slug": overrides.pop("slug", f"app-page-{frappe.generate_hash(length=8).lower()}"),
            "visibility": "Shared",
            "published": published,
            "roles": [{"role": role} for role in roles],
            "html": '<div class="mk-card">Plan</div>',
            **overrides,
        }
    )
    doc.insert(ignore_permissions=True)
    return doc.name


class PageAppTestCase(BaseAssistantTest):
    def desk_user(self, prefix: str, roles: tuple = ("Report Manager",)) -> str:
        # Production: a Desk (System) user with an ordinary role, as a page's team members are.
        user = self.make_throwaway_user(prefix, roles=roles)
        self.assertEqual(frappe.db.get_value("User", user, "user_type"), "System User")
        return user

    def personal_page(self, owner: str, slug: str = "planner") -> str:
        # Production: FACO's create_document inserts the page as the session user.
        # nosemgrep: frappe-setuser — test acts as the page's owner inside the test transaction
        frappe.set_user(owner)
        doc = frappe.get_doc({"doctype": "FAC Page", "title": "My planner", "slug": slug, "html": "<p>x</p>"})
        doc.insert()
        # nosemgrep: frappe-setuser — back to the test's own user
        frappe.set_user("Administrator")
        return doc.name


class TestPageAppAccess(PageAppTestCase):
    def test_owner_can_install_a_personal_page(self):
        owner = self.desk_user("owner")
        name = self.personal_page(owner)
        self.assertTrue(installable(name, owner))

    def test_others_cannot_install_a_personal_page(self):
        owner = self.desk_user("owner")
        name = self.personal_page(owner)
        manager = self.desk_user("manager", roles=("System Manager",))
        self.assertFalse(installable(name, manager))

    def test_a_published_shared_page_installs_for_its_roles(self):
        name = _shared_page(roles=("Projects User",))
        self.assertTrue(installable(name, self.desk_user("member", roles=("Projects User",))))
        self.assertFalse(installable(name, self.desk_user("outsider")))

    def test_a_draft_does_not_install(self):
        name = _shared_page(published=0)
        self.assertFalse(installable(name, self.desk_user("manager", roles=("System Manager",))))

    def test_a_website_user_cannot_install(self):
        # A page opened to "All" opens for website users too (fac_page.md), but only Desk users
        # get page apps.
        name = _shared_page(roles=("All",))
        website_user = self.make_throwaway_user("website")
        self.assertEqual(frappe.db.get_value("User", website_user, "user_type"), "Website User")
        self.assertFalse(installable(name, website_user))

    def test_guest_cannot_install(self):
        self.assertFalse(installable(_shared_page(roles=("All",)), "Guest"))

    def test_key_is_stable_and_per_page(self):
        first, second = _shared_page(), _shared_page()
        self.assertEqual(page_key(first), page_key(first))
        self.assertNotEqual(page_key(first), page_key(second))
        self.assertGreaterEqual(len(page_key(first)), 20)
        self.assertRegex(page_key(first), r"^[0-9a-f]+$")

    def test_key_changes_when_the_page_is_made_again(self):
        name = _shared_page(slug="made-again")
        old_key = page_key(name)
        frappe.delete_doc("FAC Page", name, ignore_permissions=True, force=True)
        # Same name, later creation: the old installs' key must not open the new page's files.
        _shared_page(slug="made-again", creation="2099-01-01 00:00:00")
        self.assertFalse(key_matches(name, old_key))
        self.assertTrue(key_matches(name, page_key(name)))

    def test_key_matches_rejects_wrong_and_missing(self):
        name = _shared_page()
        self.assertFalse(key_matches(name, "0" * 24))
        self.assertFalse(key_matches(name, ""))
        self.assertFalse(key_matches("no-such-page", page_key(name)))


class TestPageAppIcons(BaseAssistantTest):
    def test_initials_two_words(self):
        self.assertEqual(initials("Monday review"), "MR")

    def test_initials_one_word(self):
        self.assertEqual(initials("Receivables"), "R")

    def test_initials_three_words_keep_two(self):
        self.assertEqual(initials("Sales by region"), "SR")

    def test_initials_skip_non_letters(self):
        self.assertEqual(initials("2026 targets"), "2T")
        self.assertEqual(initials("🚀 Launch plan"), "LP")
        self.assertEqual(initials("!!!"), "#")
        self.assertEqual(initials(""), "#")

    def test_colour_is_fixed_per_page(self):
        self.assertEqual(icon_colour("sales-board"), icon_colour("sales-board"))
        self.assertIn(icon_colour("sales-board"), PALETTE)
        colours = {icon_colour(f"page-{i}") for i in range(10)}
        self.assertGreaterEqual(len(colours), 4)

    def test_icon_png_is_a_png_of_the_size(self):
        for size in (192, 512, 180):
            image = Image.open(io.BytesIO(icon_png("sales-board", "Sales board", size)))
            self.assertEqual(image.format, "PNG")
            self.assertEqual(image.size, (size, size))

    def test_maskable_icon_fills_the_square(self):
        image = Image.open(io.BytesIO(icon_png("sales-board", "Sales board", 512, maskable=True))).convert(
            "RGBA"
        )
        red, green, blue, alpha = image.getpixel((0, 0))
        self.assertEqual(alpha, 255)
        self.assertEqual(f"#{red:02x}{green:02x}{blue:02x}", icon_colour("sales-board"))


class TestPageAppManifest(BaseAssistantTest):
    def test_scope_is_the_app_address_with_its_slash(self):
        # Browsers match scope as a plain prefix: without the slash, page "sales" would also claim
        # "sales-report" and every personal page named "sales-<owner tag>".
        name = _shared_page()
        manifest = page_manifest(name, "light")
        self.assertEqual(app_path(name), f"/fac-app/page/{name}/")
        for key in ("id", "start_url", "scope"):
            self.assertEqual(manifest[key], app_path(name))

    def test_names_the_app_after_the_page(self):
        name = _shared_page(title="Fortnightly business review", description="Each unit's risks")
        manifest = page_manifest(name, "light")
        self.assertEqual(manifest["name"], "Fortnightly business review")
        self.assertEqual(manifest["short_name"], "Fortnightly")
        self.assertEqual(manifest["description"], "Each unit's risks")
        self.assertEqual(manifest["display"], "standalone")
        self.assertEqual(page_manifest(_shared_page(), "light")["description"], "")

    def test_lists_keyed_icons(self):
        name = _shared_page()
        icons = page_manifest(name, "light")["icons"]
        expected = [
            ("icon-192.png", "192x192", "any"),
            ("icon-512.png", "512x512", "any"),
            ("icon-maskable-512.png", "512x512", "maskable"),
        ]
        self.assertEqual(
            [(icon["src"], icon["sizes"], icon["purpose"], icon["type"]) for icon in icons],
            [
                (keyed_path(name, page_key(name), file), sizes, purpose, "image/png")
                for file, sizes, purpose in expected
            ],
        )

    def test_colours_follow_the_theme(self):
        name = _shared_page()
        light, dark = page_manifest(name, "light"), page_manifest(name, "dark")
        self.assertEqual((light["background_color"], light["theme_color"]), ("#ffffff", "#ffffff"))
        self.assertEqual((dark["background_color"], dark["theme_color"]), ("#171717", "#171717"))
