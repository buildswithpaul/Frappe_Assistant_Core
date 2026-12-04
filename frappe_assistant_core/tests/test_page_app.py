# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""Tests for installing a FAC Page as an app of its own, at /fac-app/page/<name>/."""

import frappe

from frappe_assistant_core.chat.page_app.access import installable, key_matches, page_key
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
