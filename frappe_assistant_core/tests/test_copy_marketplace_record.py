# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""Tests for the copy_marketplace_record tool: FACO makes the editable copy itself."""

import frappe

from frappe_assistant_core.plugins.core.plugin import CorePlugin
from frappe_assistant_core.plugins.core.tools.copy_marketplace_record import CopyMarketplaceRecord
from frappe_assistant_core.tests.test_marketplace_install import MarketplaceInstallCase
from frappe_assistant_core.utils.tool_category_detector import ToolCategoryDetector


class TestCopyMarketplaceRecord(MarketplaceInstallCase):
    def setUp(self):
        super().setUp()
        self.tool = CopyMarketplaceRecord()

    def copy(self, doctype: str, name: str) -> dict:
        return self.tool.execute({"doctype": doctype, "name": name})

    def test_page_copy_is_editable_and_opens_at_its_own_url(self):
        self.install()
        result = self.copy("FAC Page", self.slug)

        self.assertTrue(result["success"], result)
        page = frappe.get_doc("FAC Page", result["name"])
        self.assertEqual(page.slug, f"{self.slug}-copy")
        self.assertFalse(page.marketplace_pack)
        self.assertEqual(result["copied_from"], self.slug)
        self.assertTrue(result["page_url"].endswith(f"/app/fac-pages/{page.name}"))
        page.script = "alert('mine')"
        page.save()

    def test_skill_and_prompt_copies_are_private_drafts(self):
        self.install()
        skill = self.copy("FAC Skill", self.skill().name)
        prompt = self.copy("Prompt Template", self.prompt().name)

        for doctype, result in (("FAC Skill", skill), ("Prompt Template", prompt)):
            self.assertTrue(result["success"], result)
            doc = frappe.get_doc(doctype, result["name"])
            self.assertEqual((doc.status, doc.visibility), ("Draft", "Private"))
            self.assertFalse(doc.marketplace_pack)
        self.assertNotIn("page_url", skill)

    def test_record_not_from_a_pack_is_refused(self):
        self.install()
        local = self.copy("FAC Page", self.slug)["name"]

        result = self.copy("FAC Page", local)

        self.assertFalse(result["success"])
        self.assertIn("isn't from a marketplace pack", result["error"])
        self.assertFalse(frappe.db.exists("FAC Page", {"slug": f"{self.slug}-copy-2"}))

    def test_other_doctype_is_refused(self):
        result = self.copy("ToDo", "anything")
        self.assertFalse(result["success"])
        self.assertIn("cannot be copied from the marketplace", result["error"])

    def test_missing_record_is_reported(self):
        result = self.copy("FAC Skill", "no-such-skill-tq3c")
        self.assertFalse(result["success"])
        self.assertIn("no-such-skill-tq3c", result["error"])

    def test_asks_before_it_runs_and_is_a_write_tool(self):
        question = self.tool.confirmation({"doctype": "FAC Page", "name": "board"})
        self.assertIn("board", question)
        self.assertIsNone(self.tool.confirmation({"doctype": "FAC Page"}))
        self.assertEqual(ToolCategoryDetector().detect_category(self.tool), "write")

    def test_registered_in_core_plugin(self):
        self.assertIn("copy_marketplace_record", CorePlugin().get_tools())
