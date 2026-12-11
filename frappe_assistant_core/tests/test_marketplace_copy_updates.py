# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""A local copy remembers its marketplace original and says when a pack update changed it."""

import frappe

from frappe_assistant_core.api.fac_page import list_pages
from frappe_assistant_core.marketplace import install
from frappe_assistant_core.marketplace.local_copy import make_local_copy, original_update
from frappe_assistant_core.tests.test_marketplace_install import MarketplaceInstallCase


class TestMarketplaceCopyUpdates(MarketplaceInstallCase):
    def copies(self) -> dict[str, str]:
        return {
            "FAC Page": make_local_copy("FAC Page", self.slug),
            "FAC Skill": make_local_copy("FAC Skill", self.skill().name),
            "Prompt Template": make_local_copy("Prompt Template", self.prompt().name),
        }

    def update_to(self, commit: str, **changes) -> None:
        self.resync(self.pack_files(version="1.1.0", **changes), commit)
        install.update_pack(self.installed)

    def update_of(self, doctype: str, name: str) -> dict | None:
        return original_update(doctype, frappe.get_doc(doctype, name))

    def setUp(self):
        super().setUp()
        self.installed = self.install()

    def test_copy_records_its_original(self):
        originals = {"FAC Page": self.page(), "FAC Skill": self.skill(), "Prompt Template": self.prompt()}
        for doctype, name in self.copies().items():
            copy = frappe.get_doc(doctype, name)
            self.assertEqual(copy.copied_from, originals[doctype].name)
            self.assertEqual(copy.copied_from_hash, originals[doctype].content_hash)
            self.assertEqual(copy.copied_from_commit, "c1")

    def test_no_notice_while_the_original_is_unchanged(self):
        for doctype, name in self.copies().items():
            self.assertIsNone(self.update_of(doctype, name))

    def test_update_that_changes_the_original_flags_the_copy_with_a_compare_link(self):
        copies = self.copies()
        self.update_to("c2", skill_body="A new body.")

        update = self.update_of("FAC Skill", copies["FAC Skill"])
        self.assertEqual(update["original"], self.skill().name)
        self.assertEqual(update["title"], self.skill().title)
        self.assertEqual(update["changes_url"], f"{self.added_url}/compare/c1...c2")
        # The update left the page and the prompt as they were, so their copies are not behind.
        self.assertIsNone(self.update_of("FAC Page", copies["FAC Page"]))
        self.assertIsNone(self.update_of("Prompt Template", copies["Prompt Template"]))

    def test_editing_the_copy_does_not_raise_a_notice(self):
        name = self.copies()["FAC Skill"]
        copy = frappe.get_doc("FAC Skill", name)
        copy.content = "My own wording."
        copy.save()
        self.assertIsNone(self.update_of("FAC Skill", name))

    def test_no_notice_once_the_pack_is_uninstalled(self):
        copies = self.copies()
        self.update_to("c2", skill_body="A new body.")
        install.uninstall_pack(self.installed)
        self.assertIsNone(self.update_of("FAC Skill", copies["FAC Skill"]))

    def test_no_notice_for_a_user_who_cannot_read_the_original(self):
        name = self.copies()["FAC Skill"]
        self.update_to("c2", skill_body="A new body.")
        copy = frappe.get_doc("FAC Skill", name)
        frappe.set_user("Guest")
        self.addCleanup(frappe.set_user, "Administrator")
        self.assertIsNone(original_update("FAC Skill", copy))

    def test_desk_form_carries_the_notice(self):
        name = self.copies()["FAC Skill"]
        self.update_to("c2", skill_body="A new body.")
        copy = frappe.get_doc("FAC Skill", name)
        copy.run_method("onload")
        self.assertEqual(copy.get_onload().original_update["original"], self.skill().name)

    def test_pages_list_marks_a_copy_whose_original_changed(self):
        copy = self.copies()["FAC Page"]
        self.update_to("c2", script="document.body.dataset.v = '2';")

        rows = {row["name"]: row for row in list_pages()}
        self.assertTrue(rows[copy]["original_updated"])
        self.assertFalse(rows[self.slug]["original_updated"])
