# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""Tests for the marketplace content lock and "Make a local copy"."""

import frappe
from frappe.client import set_value

from frappe_assistant_core.marketplace import api
from frappe_assistant_core.tests.test_marketplace_install import INSTALLED, MarketplaceInstallCase

LOCKED = "comes from the marketplace pack"


class TestMarketplaceLock(MarketplaceInstallCase):
    def test_desk_edit_of_marketplace_script_refused(self):
        self.install()
        page = self.page()
        page.script = "alert('changed')"
        with self.assertRaisesRegex(frappe.ValidationError, f"{LOCKED}.*Make a local copy"):
            page.save()
        skill = self.skill()
        skill.content = "changed"
        with self.assertRaisesRegex(frappe.ValidationError, LOCKED):
            skill.save()
        prompt = self.prompt()
        prompt.template_content = "changed"
        with self.assertRaisesRegex(frappe.ValidationError, LOCKED):
            prompt.save()

    def test_prompt_argument_edit_refused(self):
        self.install()
        prompt = self.prompt()
        if not prompt.arguments:
            self.skipTest("fixture prompt has no arguments")
        prompt.arguments[0].description = "changed"
        with self.assertRaisesRegex(frappe.ValidationError, LOCKED):
            prompt.save()

    def test_api_set_value_refused(self):
        self.install()
        with self.assertRaisesRegex(frappe.ValidationError, LOCKED):
            set_value("FAC Page", self.slug, "script", "alert('changed')")
        self.assertNotEqual(frappe.db.get_value("FAC Page", self.slug, "script"), "alert('changed')")

    def test_provenance_cannot_be_set_outside_installer(self):
        self.install()
        local = frappe.get_doc(
            {
                "doctype": "FAC Skill",
                "skill_id": f"{self.skill_id}-x",
                "title": "x",
                "description": "x",
                "content": "x",
                "marketplace_pack": frappe.db.get_value(
                    "FAC Skill", {"skill_id": self.skill_id}, "marketplace_pack"
                ),
            }
        )
        with self.assertRaises(frappe.ValidationError):
            local.insert()

    def test_roles_and_published_still_editable(self):
        self.install(roles=["System Manager"])
        page = self.page()
        page.published = 1
        page.save()
        page.set("roles", [])
        page.save()
        skill = self.skill()
        skill.visibility = "Private"
        skill.save()
        self.assertEqual(frappe.db.get_value("FAC Page", self.slug, "published"), 1)
        self.assertEqual(frappe.db.get_value("FAC Skill", skill.name, "visibility"), "Private")

    def test_installer_flag_allows_update(self):
        installed = self.install()
        self.resync(self.pack_files(version="1.1.0", skill_body="A new body."), "c2")
        from frappe_assistant_core.marketplace import install

        install.update_pack(installed)
        self.assertEqual(self.skill().content.strip(), "A new body.")

    def test_local_copy_has_no_provenance_and_is_editable(self):
        self.install()
        page_copy = api.make_local_copy("FAC Page", self.slug)
        skill_copy = api.make_local_copy(
            "FAC Skill", frappe.db.get_value("FAC Skill", {"skill_id": self.skill_id})
        )
        prompt_copy = api.make_local_copy("Prompt Template", self.prompt().name)

        page = frappe.get_doc("FAC Page", page_copy)
        self.assertEqual(page.slug, f"{self.slug}-copy")
        self.assertEqual((page.origin, page.visibility, page.published), ("Local", "Only me", 0))
        self.assertFalse(page.marketplace_pack)
        self.assertFalse(page.content_hash)
        self.assertEqual(page.script, self.page().script)
        page.script = "alert('mine')"
        page.save()

        for doctype, name in (("FAC Skill", skill_copy), ("Prompt Template", prompt_copy)):
            doc = frappe.get_doc(doctype, name)
            self.assertEqual((doc.status, doc.visibility), ("Draft", "Private"))
            self.assertFalse(doc.marketplace_pack)
        self.assertEqual(frappe.db.get_value("FAC Skill", skill_copy, "skill_id"), f"{self.skill_id}-copy")
        self.assertEqual(
            len(frappe.get_doc("Prompt Template", prompt_copy).arguments), len(self.prompt().arguments)
        )
        skill = frappe.get_doc("FAC Skill", skill_copy)
        skill.content = "edited"
        skill.save()

        again = api.make_local_copy("FAC Page", self.slug)
        self.assertEqual(frappe.db.get_value("FAC Page", again, "slug"), f"{self.slug}-copy-2")

    def test_uninstall_keeps_local_copy(self):
        installed = self.install()
        page_copy = api.make_local_copy("FAC Page", self.slug)
        skill_copy = api.make_local_copy(
            "FAC Skill", frappe.db.get_value("FAC Skill", {"skill_id": self.skill_id})
        )
        api.uninstall_pack(installed)
        self.assertFalse(frappe.db.exists(INSTALLED, installed))
        self.assertFalse(frappe.db.exists("FAC Page", self.slug))
        self.assertFalse(frappe.db.exists("FAC Skill", {"skill_id": self.skill_id}))
        self.assertTrue(frappe.db.exists("FAC Page", page_copy))
        self.assertTrue(frappe.db.exists("FAC Skill", skill_copy))
