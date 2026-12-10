# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""Marketplace records: the official repo seed, the pack key and the provenance defaults."""

import frappe

from frappe_assistant_core.marketplace.seed import OFFICIAL_REPO_URL, ensure_official_repo
from frappe_assistant_core.tests.base_test import BaseAssistantTest


class TestMarketplaceDoctypes(BaseAssistantTest):
    def test_seed_creates_official_repo_once(self):
        first = ensure_official_repo()
        second = ensure_official_repo()

        self.assertEqual(first, second)
        repos = frappe.get_all(
            "FAC Marketplace Repo",
            filters={"url": OFFICIAL_REPO_URL},
            fields=["name", "is_official", "auto_update"],
        )
        self.assertEqual(len(repos), 1)
        self.assertEqual(repos[0].is_official, 1)
        self.assertEqual(repos[0].auto_update, 1)

    def test_is_official_cannot_be_set_by_hand(self):
        repo = frappe.get_doc(
            {
                "doctype": "FAC Marketplace Repo",
                "url": "https://github.com/example/tq3c-repo",
                "is_official": 1,
            }
        )
        with self.assertRaises(frappe.ValidationError):
            repo.insert()

    def test_pack_unique_per_repo(self):
        repo = frappe.get_doc(
            {"doctype": "FAC Marketplace Repo", "url": "https://github.com/example/tq3c-repo"}
        ).insert()
        pack = {"doctype": "FAC Marketplace Pack", "repo": repo.name, "pack_id": "tq3c-pack"}
        frappe.get_doc(pack).insert()
        with self.assertRaises(frappe.ValidationError):
            frappe.get_doc(pack).insert()

    def test_page_origin_defaults_local(self):
        page = frappe.new_doc("FAC Page")

        self.assertEqual(page.origin, "Local")
        self.assertFalse(page.marketplace_pack)
