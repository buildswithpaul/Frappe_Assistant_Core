# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""Tests for installing a FAC Page as an app of its own, at /fac-app/page/<name>/app."""

import io
import json

import frappe
from frappe.utils import set_request
from frappe.website.serve import get_response
from PIL import Image

from frappe_assistant_core.chat.page_app.access import installable, key_matches, page_key
from frappe_assistant_core.chat.page_app.icons import ICON_SIZES, PALETTE, icon_colour, icon_png, initials
from frappe_assistant_core.chat.page_app.manifest import app_path, app_scope, keyed_path, page_manifest
from frappe_assistant_core.chat.page_app.renderer import FacPageAppRenderer
from frappe_assistant_core.chat.utils.security_headers import spa_headers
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

    def fetch(self, path: str, user: str):
        # nosemgrep: frappe-setuser — the request is served as this user, as a logged-in browser's is
        frappe.set_user(user)
        set_request(method="GET", path=path)
        return get_response()

    def fetch_behind_nginx(self, path: str, user: str):
        """Follow redirects as a browser does on a production site, where bench's and
        frappe_docker's nginx config has `rewrite ^(.+)/$ $1 permanent`."""
        for _hop in range(5):
            if len(path) > 1 and path.endswith("/"):
                path = path.rstrip("/")
                continue
            response = self.fetch(path, user)
            if response.status_code not in (301, 302):
                return response
            path = response.headers["Location"]
        self.fail(f"Redirect loop at {path}")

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
    def test_scope_ends_in_a_slash_and_holds_the_address(self):
        # Browsers match scope as a plain prefix: without the slash, page "sales" would also claim
        # "sales-report" and every personal page named "sales-<owner tag>".
        name = _shared_page()
        manifest = page_manifest(name, "light")
        self.assertEqual((manifest["id"], manifest["scope"]), (f"/fac-app/page/{name}/",) * 2)
        # A browser ignores a start_url outside the scope.
        self.assertEqual(manifest["start_url"], f"/fac-app/page/{name}/app")
        self.assertEqual((app_scope(name), app_path(name)), (manifest["scope"], manifest["start_url"]))

    def test_names_the_app_after_the_page(self):
        name = _shared_page(title="Fortnightly business review", description="Each unit's risks")
        manifest = page_manifest(name, "light")
        self.assertEqual(manifest["name"], "Fortnightly business review")
        self.assertEqual(manifest["short_name"], "Fortnightly")
        self.assertEqual(manifest["description"], "Each unit's risks")
        self.assertEqual(manifest["display"], "standalone")
        self.assertEqual(page_manifest(_shared_page(), "light")["description"], "")

    def test_the_home_screen_name_stops_at_a_whole_word(self):
        # The 12-character cut left "Open Sales O" under the icon on an iPhone.
        name = _shared_page(title="Open Sales Orders by Production Stage")
        self.assertEqual(page_manifest(name, "light")["short_name"], "Open Sales")
        name = _shared_page(title="Manufacturing overview")
        self.assertEqual(page_manifest(name, "light")["short_name"], "Manufacturin")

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


class TestPageAppRenderer(PageAppTestCase):
    def setUp(self):
        super().setUp()
        # Production serves with developer mode off, where Frappe caches website 404s per URL for
        # every user; this flag turns that cache on here as it is in production.
        frappe.flags.force_website_cache = True
        self.addCleanup(setattr, frappe.flags, "force_website_cache", False)
        self.addCleanup(frappe.set_user, "Administrator")

    def member_and_page(self, **overrides):
        member = self.desk_user("member", roles=("Projects User",))
        return member, _shared_page(roles=("Projects User",), **overrides)

    def refusal(self, response) -> tuple:
        return response.status_code, response.get_data(), response.headers.get("Content-Type")

    def test_guest_is_sent_to_log_in_and_back_to_the_app(self):
        _member, name = self.member_and_page()
        response = self.fetch(app_path(name), "Guest")
        self.assertEqual(response.status_code, 302)
        self.assertEqual(response.headers["Location"], f"/login?redirect-to=%2Ffac-app%2Fpage%2F{name}%2Fapp")

    def test_the_short_address_redirects(self):
        member, name = self.member_and_page()
        for path in (f"/fac-app/page/{name}", f"/fac-app/page/{name}/"):
            response = self.fetch(path, member)
            # Temporary: a phone keeps a permanent redirect, and would keep a wrong one for good.
            self.assertEqual(response.status_code, 302)
            self.assertEqual(response.headers["Location"], app_path(name))

    def test_opens_behind_nginx(self):
        member, name = self.member_and_page()
        for path in (page_manifest(name, "light")["start_url"], f"/fac-app/page/{name}", app_scope(name)):
            self.assertEqual(self.fetch_behind_nginx(path, member).status_code, 200, path)

    def test_shell_for_someone_who_may_install(self):
        member, name = self.member_and_page(title="Monday review")
        response = self.fetch(app_path(name), member)
        body = response.get_data(as_text=True)
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.headers["Content-Type"].startswith("text/html"))
        key = page_key(name)
        self.assertIn(
            f'<link rel="manifest" href="{keyed_path(name, key, "manifest.webmanifest")}" crossorigin="use-credentials">',
            body,
        )
        self.assertIn(f'rel="apple-touch-icon" href="{keyed_path(name, key, "apple-touch-icon.png")}"', body)
        # The browser tab shows the page's own icon, not a 404 for /favicon.ico.
        self.assertIn(
            f'<link rel="icon" type="image/png" href="{keyed_path(name, key, "icon-192.png")}">', body
        )
        self.assertIn("<title>Monday review</title>", body)
        self.assertIn('id="fac-page-app"', body)
        self.assertEqual(
            response.headers["Content-Security-Policy"], spa_headers()["Content-Security-Policy"]
        )
        self.assertEqual(response.headers["X-Frame-Options"], "SAMEORIGIN")
        self.assertEqual(response.headers["Cache-Control"], "no-store")

    def test_shell_boots_the_page_app(self):
        member, name = self.member_and_page()
        body = self.fetch(app_path(name), member).get_data(as_text=True)
        boot = json.loads(body.split("window.fac_page_app = ", 1)[1].split(";</script>", 1)[0])
        self.assertEqual(boot["name"], name)
        self.assertEqual(boot["user"], member)
        self.assertEqual(boot["desk_url"], f"/app/fac-pages/{name}")
        self.assertIn(boot["theme"], ("light", "dark", "automatic"))

    def test_refusals_are_identical(self):
        owner = self.desk_user("owner")
        personal = self.personal_page(owner)
        _member, shared = self.member_and_page(title="Secret board")
        draft = _shared_page(published=0, title="Secret draft")
        website_user = self.make_throwaway_user("website")
        manager = self.desk_user("manager", roles=("System Manager",))
        refusals = [
            self.fetch(app_path("no-such-page"), owner),
            self.fetch(app_path(personal), manager),
            self.fetch(app_path(shared), self.desk_user("outsider")),
            self.fetch(app_path(draft), manager),
            self.fetch(app_path(shared), website_user),
        ]
        self.assertEqual(refusals[0].status_code, 404)
        self.assertEqual({self.refusal(r) for r in refusals}, {self.refusal(refusals[0])})
        for response in refusals:
            body = response.get_data(as_text=True)
            self.assertNotIn("Secret", body)
            self.assertNotIn(page_key(shared), body)

    def test_a_refusal_says_so_and_links_to_desk(self):
        # An installed app has no address bar: the refusal it opens to must offer a way out.
        response = self.fetch(app_path("no-such-page"), self.desk_user("owner"))
        self.assertEqual(response.status_code, 404)
        self.assertTrue(response.headers["Content-Type"].startswith("text/html"))
        body = response.get_data(as_text=True)
        self.assertIn("This page is no longer available to you.", body)
        self.assertIn('href="/app/fac-pages"', body)

    def test_a_refusal_does_not_turn_the_page_off_for_others(self):
        member, name = self.member_and_page()
        self.assertEqual(self.fetch(app_path(name), self.desk_user("outsider")).status_code, 404)
        self.assertEqual(self.fetch(app_path(name), member).status_code, 200)
        self.assertFalse(frappe.cache.hget("website_404", frappe.local.request.url))

    def test_works_with_chat_switched_off(self):
        # A fresh install has FAC Chat off (enable_fac_chat defaults to 0); page apps must not care.
        # is_chat_enabled() reads this request cache first, wherever it is imported from.
        member, name = self.member_and_page()
        frappe.local._fac_chat_enabled = False
        self.addCleanup(setattr, frappe.local, "_fac_chat_enabled", None)
        self.assertEqual(self.fetch(app_path(name), member).status_code, 200)

    def test_manifest_by_key_needs_no_login(self):
        _member, name = self.member_and_page()
        response = self.fetch(keyed_path(name, page_key(name), "manifest.webmanifest"), "Guest")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["Content-Type"], "application/manifest+json")
        self.assertEqual(json.loads(response.get_data()), page_manifest(name, "light"))

    def test_icons_by_key_need_no_login(self):
        _member, name = self.member_and_page()
        for file in ICON_SIZES:
            response = self.fetch(keyed_path(name, page_key(name), file), "Guest")
            self.assertEqual(response.status_code, 200, file)
            self.assertEqual(response.headers["Content-Type"], "image/png")
            self.assertEqual(response.headers["Cache-Control"], "public, max-age=86400")

    def test_wrong_key_reads_as_missing(self):
        member, name = self.member_and_page()
        missing = self.refusal(self.fetch(app_path("no-such-page"), member))
        for file in ("manifest.webmanifest", "icon-192.png"):
            self.assertEqual(self.refusal(self.fetch(keyed_path(name, "0" * 24, file), "Guest")), missing)
        self.assertEqual(
            self.refusal(self.fetch(keyed_path(name, page_key(name), "secrets.txt"), "Guest")), missing
        )

    def test_leaves_other_paths_alone(self):
        for path in ("/copilot/pages/x", "/app/fac-pages/x", "/fac-application", "/fac-app/set/x/"):
            set_request(method="GET", path=path)
            self.assertFalse(FacPageAppRenderer(path).can_render(), path)
