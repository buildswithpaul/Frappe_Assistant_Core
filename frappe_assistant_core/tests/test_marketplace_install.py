# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""Tests for installing, updating, rolling back and uninstalling marketplace packs."""

import json
from unittest.mock import patch

import frappe

from frappe_assistant_core.api.handlers.prompts import PromptTemplateManager, _get_prompt_from_database
from frappe_assistant_core.api.handlers.resources import SkillManager
from frappe_assistant_core.assistant_core.doctype.prompt_template.prompt_template import PromptTemplate
from frappe_assistant_core.marketplace import api, install, sync
from frappe_assistant_core.marketplace.hashing import content_hash
from frappe_assistant_core.marketplace.seed import ensure_official_repo
from frappe_assistant_core.marketplace.sync import sync_repo
from frappe_assistant_core.tests.test_marketplace_format import load_fixture
from frappe_assistant_core.tests.test_marketplace_sync import MarketplaceSyncCase

PACK_PATH = "packs/ops-basics/pack.json"
PAGE_DIR = "packs/ops-basics/pages/todo-board/"
SKILL_PATH = "packs/ops-basics/skills/daily-review.md"
PROMPT_PATH = "packs/ops-basics/prompts/summarise-todos.json"
INSTALLED = "FAC Installed Pack"


class MarketplaceInstallCase(MarketplaceSyncCase):
    def setUp(self):
        super().setUp()
        # The dev database keeps records from earlier runs, so every test uses ids of its own.
        tag = frappe.generate_hash(length=6).lower()
        self.slug = f"tq3c-board-{tag}"
        self.skill_id = f"tq3c-review-{tag}"
        self.prompt_id = f"tq3c-summary-{tag}"

    def pack_files(
        self,
        version="1.0.0",
        script=None,
        reads=None,
        writes=None,
        requires=None,
        page_requires=None,
        extra_skill=None,
        drop_prompt=False,
        blocklist=None,
        skill_body=None,
        template=None,
        arguments=None,
    ) -> dict[str, bytes]:
        """The fixture repo with this test's ids and the given changes, as a host would serve it."""
        files = load_fixture()
        files.pop("blocklist.json")
        pack = json.loads(files[PACK_PATH])
        pack.update(version=version, min_fac_version="3.0.0", requires=requires or {})
        files[PACK_PATH] = json.dumps(pack).encode()

        page = json.loads(files[PAGE_DIR + "page.json"])
        page["slug"] = self.slug
        if reads:
            page["manifest"]["reads"] = reads
        if writes is not None:
            page["manifest"]["writes"] = writes
        if page_requires:
            page["manifest"]["requires"] = page_requires
        files[PAGE_DIR + "page.json"] = json.dumps(page).encode()
        if script is not None:
            files[PAGE_DIR + "script.js"] = script.encode()

        skill = files[SKILL_PATH].decode().replace("skill_id: daily-review", f"skill_id: {self.skill_id}")
        if skill_body:
            skill = skill.replace("Review every open ToDo and summarise what is overdue.", skill_body)
        files[SKILL_PATH] = skill.encode()
        if extra_skill:
            files["packs/ops-basics/skills/extra.md"] = (
                f"---\nskill_id: {extra_skill}\ntitle: Extra\ndescription: An added skill.\n---\nBody\n"
            ).encode()

        if drop_prompt:
            files.pop(PROMPT_PATH)
        else:
            prompt = json.loads(files[PROMPT_PATH])
            prompt["prompt_id"] = self.prompt_id
            if template:
                prompt["template_content"] = template
            if arguments:
                prompt["arguments"] = arguments
            files[PROMPT_PATH] = json.dumps(prompt).encode()
        if blocklist is not None:
            files["blocklist.json"] = json.dumps({"entries": blocklist}).encode()
        return files

    def synced_pack(self, files=None, commit="c1") -> str:
        self.repo = getattr(self, "repo", None) or self.make_repo()
        self.serve(files or self.pack_files(), commit=commit)
        sync_repo(self.repo)
        return frappe.db.get_value("FAC Marketplace Pack", {"repo": self.repo, "pack_id": "ops-basics"})

    def resync(self, files, commit) -> None:
        self.serve(files, commit=commit)
        sync_repo(self.repo)

    def install(self, roles=None, files=None) -> str:
        pack = self.synced_pack(files)
        return install.install_pack(pack, {self.slug: roles or []}, "c1")["installed"]

    def block(self, *entries) -> None:
        official = ensure_official_repo()
        self.serve(self.pack_files(blocklist=list(entries)), commit="o1")
        sync_repo(official)

    def page(self, name=None):
        return frappe.get_doc("FAC Page", name or self.slug)

    def skill(self):
        return frappe.get_doc("FAC Skill", {"skill_id": self.skill_id})

    def prompt(self):
        return frappe.get_doc("Prompt Template", {"prompt_id": self.prompt_id})

    def status(self, installed: str) -> str:
        return frappe.db.get_value(INSTALLED, installed, "status")


class TestMarketplaceInstall(MarketplaceInstallCase):
    def test_install_creates_records_with_provenance(self):
        installed = self.install(roles=["System Manager"])
        page = self.page()
        # The admin picks the page's roles while installing, so it opens for them at once.
        self.assertEqual((page.visibility, page.published, page.origin), ("Shared", 1, "Marketplace"))
        self.assertEqual(page.marketplace_pack, installed)
        self.assertEqual([row.role for row in page.roles], ["System Manager"])
        self.assertEqual(frappe.parse_json(page.manifest)["reads"], ["ToDo"])
        for doc in (self.skill(), self.prompt()):
            self.assertEqual((doc.status, doc.visibility), ("Published", "Public"))
            self.assertEqual(doc.owner_user, frappe.session.user)
            self.assertEqual(doc.marketplace_pack, installed)
        record = frappe.get_doc(INSTALLED, installed)
        self.assertEqual(
            (record.status, record.installed_commit, record.installed_version), ("Installed", "c1", "1.0.0")
        )
        self.assertEqual(
            sorted((row.item_doctype, row.item_key) for row in record.items),
            sorted(
                [("FAC Page", self.slug), ("FAC Skill", self.skill_id), ("Prompt Template", self.prompt_id)]
            ),
        )

    def assert_hash_contract(self, installed: str) -> None:
        metadata = frappe.parse_json(frappe.db.get_value(INSTALLED, installed, "installed_metadata"))
        catalogue = sync._catalogue_hashes(metadata)
        specs = (
            {("FAC Page", page["slug"]): page for page in metadata["pages"]}
            | {("FAC Skill", s["skill_id"]): s["fields"] for s in metadata["skills"]}
            | {("Prompt Template", p["prompt_id"]): p["fields"] for p in metadata["prompts"]}
        )
        for row in frappe.get_doc(INSTALLED, installed).items:
            frappe.clear_document_cache(row.item_doctype, row.item_name)
            saved = frappe.get_doc(row.item_doctype, row.item_name)
            spec_hash = content_hash(row.item_doctype, specs[(row.item_doctype, row.item_key)])
            with self.subTest(doctype=row.item_doctype):
                self.assertEqual(content_hash(row.item_doctype, saved.as_dict()), spec_hash)
                self.assertEqual(saved.content_hash, spec_hash)
                self.assertIn(spec_hash, catalogue)

    def test_hash_contract_holds_for_every_kind(self):
        self.assert_hash_contract(self.install())

    def test_hash_contract_holds_when_a_pack_leaves_fields_out(self):
        files = self.pack_files()
        # A pack author may omit optional fields; they get the defaults Desk would give them.
        files[SKILL_PATH] = (
            f"---\nskill_id: {self.skill_id}\ntitle: T\ndescription: D\n---\nBody\n"
        ).encode()
        prompt = json.loads(files[PROMPT_PATH])
        prompt.pop("rendering_engine")
        prompt["arguments"] = [{"argument_name": "user"}]
        files[PROMPT_PATH] = json.dumps(prompt).encode()
        files[PAGE_DIR + "style.css"] = b""
        pack = self.synced_pack(files)
        self.assert_hash_contract(install.install_pack(pack, {}, "c1")["installed"])
        self.assertEqual(self.skill().skill_type, "Tool Usage")
        prompt = self.prompt()
        self.assertEqual(prompt.rendering_engine, "Jinja2")
        self.assertEqual((prompt.arguments[0].argument_type, prompt.arguments[0].is_required), ("string", 0))

    def test_install_keeps_a_dropdowns_choices(self):
        choice = {
            "argument_name": "user",
            "argument_type": "select",
            "description": "Whose todos",
            "allowed_values": "Mine,Everyone",
        }
        self.install(files=self.pack_files(arguments=[choice]))
        name = frappe.db.get_value("Prompt Template", {"prompt_id": self.prompt_id})
        prompt = frappe.get_doc("Prompt Template", name)
        self.assertEqual(prompt.arguments[0].allowed_values, "Mine,Everyone")
        listed = PromptTemplateManager().get_prompt_for_mcp(prompt)
        self.assertEqual(listed["arguments"][0]["enum"], ["Mine", "Everyone"])
        self.assertEqual(content_hash("Prompt Template", prompt.as_dict()), prompt.content_hash)

    def test_preview_install_describes_pack(self):
        pack = self.synced_pack()
        preview = install.preview_install(pack)
        self.assertEqual((preview["commit"], preview["version"], preview["missing"]), ("c1", "1.0.0", []))
        self.assertFalse(preview["blocked"])
        self.assertEqual(len(preview["items"]), 3)
        self.assertFalse(any(item["clash"] for item in preview["items"]))
        descriptions = {item["kind"]: item["description"] for item in preview["items"]}
        self.assertEqual(descriptions["skills"], "Walk through the day's open tasks.")
        self.assertEqual(descriptions["prompts"], "Summarise open todos for a user.")
        page = preview["pages"][0]
        self.assertEqual(page["description"], "Edit todo descriptions in place.")
        self.assertEqual(page["suggested_roles_here"], ["System Manager"])
        self.assertIn("Reads ToDo", page["describe"])
        owner_and_name = self.added_url.removeprefix("https://github.com/")
        self.assertEqual(
            page["preview_urls"],
            [f"https://raw.githubusercontent.com/{owner_and_name}/c1/{PAGE_DIR}preview.png"],
        )
        blob = f"https://github.com/{owner_and_name}/blob/c1/"
        sources = {item["kind"]: item["source_url"] for item in preview["items"]}
        self.assertEqual(sources["skills"], blob + SKILL_PATH)
        self.assertEqual(sources["prompts"], blob + PROMPT_PATH)
        tree = f"https://github.com/{owner_and_name}/tree/c1/{PAGE_DIR.rstrip('/')}"
        self.assertEqual((sources["pages"], page["source_url"]), (tree, tree))

    def test_install_refuses_missing_requirement(self):
        pack = self.synced_pack(
            self.pack_files(page_requires={"doctypes": ["Tq3c Missing"]}, requires={"apps": ["tq3c_app"]})
        )
        preview = install.preview_install(pack)
        missing = preview["missing"]
        self.assertEqual(len(missing), 2)
        self.assertTrue(any("Tq3c Missing" in line for line in missing))
        self.assertTrue(any("tq3c_app" in line for line in missing))
        page_missing, pack_missing = preview["pages"][0]["missing"], preview["pack_missing"]
        self.assertEqual((len(page_missing), len(pack_missing)), (1, 1))
        self.assertIn("Tq3c Missing", page_missing[0])
        self.assertIn("tq3c_app", pack_missing[0])
        with self.assertRaises(frappe.ValidationError):
            install.install_pack(pack, {}, "c1")
        self.assertFalse(frappe.db.exists(INSTALLED, {"repo": self.repo}))

    def assert_install_refused(self, reads, message):
        pack = self.synced_pack(self.pack_files(reads=reads))
        self.assertTrue(any(message in line for line in install.preview_install(pack)["read_scope_problems"]))
        with self.assertRaises(frappe.ValidationError) as caught:
            install.install_pack(pack, {}, "c1")
        self.assertIn(message, str(caught.exception))
        self.assertFalse(frappe.db.exists(INSTALLED, {"repo": self.repo}))

    def test_install_refuses_a_report_that_reads_a_denied_doctype(self):
        # A standard Frappe Script Report whose ref_doctype is User.
        self.assert_install_refused(
            ["ToDo", "Permitted Documents For User"], "reads User, which no page may read"
        )

    def test_install_refuses_a_code_report_whose_doctype_is_not_declared(self):
        # A standard Frappe Script Report on Address.
        self.assert_install_refused(["ToDo", "Addresses And Contacts"], "must also declare Address")

    def test_install_allows_a_code_report_whose_doctype_is_declared(self):
        installed = self.install(files=self.pack_files(reads=["ToDo", "Address", "Addresses And Contacts"]))
        self.assertTrue(installed)

    def custom_report(self, reference_report: str, columns: str = "[]") -> str:
        # A user's "Save As" on a report in Desk saves a Custom Report through this endpoint.
        from frappe.desk.query_report import save_report

        name = f"tq3c-custom-{frappe.generate_hash(length=6).lower()}"
        return save_report(reference_report, name, columns, "{}")

    def test_install_refuses_a_custom_report_over_a_code_report_whose_doctype_is_not_declared(self):
        report = self.custom_report("Addresses And Contacts")
        self.assert_install_refused(["ToDo", report], "must also declare Address")

    def test_install_allows_a_custom_report_over_a_code_report_whose_doctype_is_declared(self):
        report = self.custom_report("Addresses And Contacts")
        self.assertTrue(self.install(files=self.pack_files(reads=["ToDo", "Address", report])))

    def test_install_refuses_a_custom_report_over_a_report_on_a_denied_doctype(self):
        report = self.custom_report("Permitted Documents For User")
        self.assert_install_refused(["ToDo", report], "reads User, which no page may read")

    def test_install_refuses_a_custom_report_whose_columns_read_an_undeclared_doctype(self):
        columns = '[{"fieldname": "full_name", "doctype": "User", "link_field": "owner"}]'
        report = self.custom_report("Addresses And Contacts", columns)
        self.assert_install_refused(["ToDo", "Address", report], "adds columns from User")

    def test_install_refuses_a_custom_report_whose_reference_is_gone(self):
        report = self.custom_report("Addresses And Contacts")
        # No route in Desk clears it: a direct database write or a deleted custom base report does.
        frappe.db.set_value("Report", report, "reference_report", "Tq3c No Such Report")
        self.assert_install_refused(["ToDo", "Address", report], "missing or loops back")

    def assert_write_refused(self, doctype: str, message: str) -> None:
        writes = [{"method": "set_value", "doctype": doctype, "fields": ["role_profile"]}]
        pack = self.synced_pack(self.pack_files(writes=writes))
        preview = install.preview_install(pack)
        self.assertTrue(
            any(
                message in line for line in preview["read_scope_problems"] + [preview["invalid_reason"] or ""]
            ),
            preview,
        )
        with self.assertRaises(frappe.ValidationError) as caught:
            install.install_pack(pack, {}, "c1")
        self.assertIn(message, str(caught.exception))
        self.assertFalse(frappe.db.exists(INSTALLED, {"repo": self.repo}))

    def test_install_refuses_a_write_to_a_child_table(self):
        # Frappe's set_value and delete on a child row save its parent (frappe/client.py), so a write
        # to User Role Profile re-derives a User's roles. User Role Profile is new in v16.
        if frappe.db.exists("DocType", "User Role Profile"):
            self.assert_write_refused("User Role Profile", "User Role Profile is a child table")
        self.assert_write_refused("Block Module", "Block Module is a child table")

    def test_install_refuses_a_write_to_has_role(self):
        self.assert_write_refused("Has Role", "Has Role")

    def test_install_refuses_a_read_of_a_child_table(self):
        self.assert_install_refused(["ToDo", "Block Module"], "Block Module is a child table")

    def assert_writes_refused(self, writes: list[dict], message: str) -> None:
        pack = self.synced_pack(self.pack_files(writes=writes))
        self.assertTrue(any(message in line for line in install.preview_install(pack)["read_scope_problems"]))
        with self.assertRaises(frappe.ValidationError) as caught:
            install.install_pack(pack, {}, "c1")
        self.assertIn(message, str(caught.exception))
        self.assertFalse(frappe.db.exists(INSTALLED, {"repo": self.repo}))

    def test_install_refuses_a_declared_table_field_whose_rows_are_denied(self):
        # Address.links is a Table of Dynamic Link (Core): set_value with a list rewrites those rows.
        self.assert_writes_refused(
            [{"method": "set_value", "doctype": "Address", "fields": ["address_line1", "links"]}],
            "Address.links",
        )

    def test_install_refuses_a_whole_record_write_whose_tables_are_denied(self):
        self.assert_writes_refused(
            [{"method": "insert", "doctype": "Address", "fields": []}], "Address.links"
        )

    def test_install_allows_a_write_that_leaves_denied_tables_alone(self):
        writes = [{"method": "set_value", "doctype": "Address", "fields": ["address_line1"]}]
        self.assertTrue(self.install(files=self.pack_files(reads=["ToDo", "Address"], writes=writes)))

    def test_install_refuses_a_doctype_of_a_system_module_not_on_the_named_list(self):
        for doctype in ("Session Default Settings", "Kanban Board"):
            with self.subTest(doctype=doctype):
                self.assert_install_refused(["ToDo", doctype], f"{doctype} belongs to the")

    def test_install_allows_the_desk_doctypes_on_the_module_allowlist(self):
        self.assertTrue(self.install(files=self.pack_files(reads=["ToDo", "Note", "Event"])))

    def test_install_refuses_a_name_that_is_not_the_records_own(self):
        self.assert_install_refused(["todo"], "todo must be written as ToDo.")

    def test_install_refuses_blocked(self):
        pack = self.synced_pack()
        self.block({"repo_url": self.added_url, "pack_id": "ops-basics", "reason": "Pulled"})
        with self.assertRaises(frappe.ValidationError) as caught:
            install.install_pack(pack, {}, "c1")
        self.assertIn("Pulled", str(caught.exception))
        self.assertFalse(frappe.db.exists("FAC Page", self.slug))

    def test_install_refuses_a_second_install(self):
        pack = self.synced_pack()
        install.install_pack(pack, {}, "c1")
        with self.assertRaises(frappe.ValidationError):
            install.install_pack(pack, {}, "c1")

    def test_skill_clash_skipped_not_overwritten(self):
        local = frappe.get_doc(
            {
                "doctype": "FAC Skill",
                "skill_id": self.skill_id,
                "title": "Mine",
                "description": "My own skill.",
                "content": "Local body",
            }
        ).insert()
        pack = self.synced_pack()
        self.assertTrue(
            next(i for i in install.preview_install(pack)["items"] if i["kind"] == "skills")["clash"]
        )
        result = install.install_pack(pack, {}, "c1")
        self.assertIn({"key": self.skill_id, "reason": "already exists on this site"}, result["skipped"])
        local.reload()
        self.assertEqual((local.content, local.marketplace_pack), ("Local body", None))
        keys = [row.item_key for row in frappe.get_doc(INSTALLED, result["installed"]).items]
        self.assertNotIn(self.skill_id, keys)

    def test_page_slug_clash_gets_suffix(self):
        frappe.get_doc(
            {"doctype": "FAC Page", "title": "Mine", "slug": self.slug, "visibility": "Shared"}
        ).insert()
        installed = self.install()
        row = next(r for r in frappe.get_doc(INSTALLED, installed).items if r.item_doctype == "FAC Page")
        self.assertEqual((row.item_key, row.item_name), (self.slug, f"{self.slug}-2"))
        self.assertEqual(self.page(f"{self.slug}-2").marketplace_pack, installed)
        self.assertFalse(self.page().marketplace_pack)

    def test_install_refuses_a_stale_expected_commit(self):
        pack = self.synced_pack()
        self.assertEqual(install.preview_install(pack)["commit"], "c1")
        self.resync(self.pack_files(version="1.1.0", reads=["ToDo", "Note"]), commit="c2")
        with self.assertRaises(frappe.ValidationError) as caught:
            install.install_pack(pack, {}, "c1")
        self.assertIn("changed since you opened it", str(caught.exception))
        self.assertFalse(frappe.db.exists(INSTALLED, {"repo": self.repo}))
        self.assertTrue(install.install_pack(pack, {}, "c2")["installed"])


class TestMarketplaceUpdate(MarketplaceInstallCase):
    def install_then_unpublish(self) -> str:
        installed = self.install(roles=["System Manager"])
        # Install publishes the page; an admin unpublishes it from Desk before the update arrives.
        page = self.page()
        page.published = 0
        page.save()
        return installed

    def test_update_keeps_roles_and_published(self):
        installed = self.install_then_unpublish()
        self.resync(self.pack_files(version="1.1.0", script="console.log('v2');"), commit="c2")
        self.assertEqual(self.status(installed), "Update available")
        result = install.update_pack(installed)
        self.assertTrue(result["applied"])
        page = self.page()
        self.assertEqual(page.script, "console.log('v2');")
        self.assertEqual((page.published, [r.role for r in page.roles]), (0, ["System Manager"]))
        record = frappe.get_doc(INSTALLED, installed)
        self.assertEqual((record.installed_commit, record.previous_commit), ("c2", "c1"))
        self.assertEqual((record.installed_version, record.status), ("1.1.0", "Installed"))
        self.assert_hash_contract(installed)

    assert_hash_contract = TestMarketplaceInstall.assert_hash_contract

    def test_update_adds_and_removes_items(self):
        installed = self.install()
        prompt_name = self.prompt().name
        extra = f"{self.skill_id}-extra"
        self.resync(self.pack_files(version="1.1.0", extra_skill=extra, drop_prompt=True), commit="c2")
        preview = install.preview_update(installed)
        self.assertEqual(preview["added"], [extra])
        self.assertEqual(preview["removed"], [self.prompt_id])
        self.assertFalse(preview["widens"])
        install.update_pack(installed)
        self.assertFalse(frappe.db.exists("Prompt Template", prompt_name))
        self.assertEqual(frappe.db.get_value("FAC Skill", {"skill_id": extra}, "marketplace_pack"), installed)

    def test_preview_update_reports_widening(self):
        installed = self.install()
        self.resync(self.pack_files(version="1.1.0", reads=["ToDo", "Note"]), commit="c2")
        preview = install.preview_update(installed)
        self.assertTrue(preview["widens"])
        self.assertEqual(preview["changed"], [self.slug])
        self.assertIn("Reads Note", preview["widened_pages"][0]["describe"])

    def test_rollback_restores_previous_content(self):
        installed = self.install_then_unpublish()
        with self.assertRaises(frappe.ValidationError):
            install.rollback_pack(installed)
        original = self.page().script
        self.resync(self.pack_files(version="1.1.0", script="console.log('v2');"), commit="c2")
        install.update_pack(installed)
        install.rollback_pack(installed)
        page = self.page()
        self.assertEqual((page.script, page.published), (original, 0))
        record = frappe.get_doc(INSTALLED, installed)
        self.assertEqual((record.installed_commit, record.installed_version), ("c1", "1.0.0"))
        self.assertEqual(record.status, "Update available")
        self.assert_hash_contract(installed)

    def test_uninstall_removes_records(self):
        local = frappe.get_doc(
            {
                "doctype": "FAC Skill",
                "skill_id": self.skill_id,
                "title": "Mine",
                "description": "My own skill.",
                "content": "Local body",
            }
        ).insert()
        installed = self.install()
        prompt_name = self.prompt().name
        deleted = install.uninstall_pack(installed)
        self.assertEqual(sorted(deleted), sorted([self.slug, prompt_name]))
        self.assertFalse(frappe.db.exists("FAC Page", self.slug))
        self.assertFalse(frappe.db.exists("Prompt Template", prompt_name))
        self.assertFalse(frappe.db.exists(INSTALLED, installed))
        self.assertTrue(frappe.db.exists("FAC Skill", local.name))

    def test_installed_version_hash_blocks_installed_pack_not_the_fixing_update(self):
        installed = self.install()
        v1_page = frappe.db.get_value("FAC Page", self.slug, "content_hash")
        self.resync(self.pack_files(version="1.1.0", script="console.log('fixed');"), commit="c2")
        self.block({"repo_url": self.added_url, "pack_id": "ops-basics", "content_hash": v1_page})
        self.assertEqual(self.status(installed), "Blocked")
        row = frappe.db.get_value("FAC Marketplace Pack", {"repo": self.repo}, "blocked")
        self.assertEqual(row, 0)
        install.update_pack(installed)
        self.assertEqual(self.status(installed), "Installed")

    def test_update_leaves_a_local_record_under_the_same_name_alone(self):
        installed = self.install()
        # The admin deletes the installed page and builds a local Shared page with the same slug.
        frappe.delete_doc("FAC Page", self.slug)
        frappe.get_doc(
            {
                "doctype": "FAC Page",
                "title": "Mine",
                "slug": self.slug,
                "visibility": "Shared",
                "script": "mine",
            }
        ).insert()
        self.resync(self.pack_files(version="1.1.0", script="console.log('v2');"), commit="c2")
        preview = install.preview_update(installed)
        self.assertEqual((preview["widens"], preview["opted_out"]), (False, [self.slug]))
        result = install.update_pack(installed)
        self.assertIn({"key": self.slug, "reason": "deleted on this site"}, result["skipped"])
        local = self.page()
        self.assertEqual((local.script, local.marketplace_pack), ("mine", None))
        self.assertFalse(frappe.db.exists("FAC Page", f"{self.slug}-2"))

    def test_deleted_page_is_an_opt_out_that_auto_update_respects(self):
        installed = self.installed_with_auto_update()
        # The admin deletes the installed page in Desk.
        frappe.delete_doc("FAC Page", self.slug)
        self.resync(self.pack_files(version="1.1.0", skill_body="New body"), commit="c2")
        result = install.update_pack(installed, by_scheduler=True)
        self.assertTrue(result["applied"])
        self.assertIn({"key": self.slug, "reason": "deleted on this site"}, result["skipped"])
        self.assertEqual(self.skill().content, "New body")
        self.assertFalse(frappe.db.exists("FAC Page", self.slug))
        self.assertEqual(self.opted_out_rows(installed), [self.slug])

    def test_deleted_skill_and_prompt_are_opt_outs_that_updates_respect(self):
        installed = self.installed_with_auto_update()
        # The admin deletes the installed skill and prompt in Desk.
        frappe.delete_doc("FAC Skill", self.skill().name)
        frappe.delete_doc("Prompt Template", self.prompt().name)
        self.resync(
            self.pack_files(version="1.1.0", skill_body="New body", template="Summarise for {{ user }} now."),
            commit="c2",
        )
        self.assertEqual(
            sorted(install.preview_update(installed)["opted_out"]), sorted([self.skill_id, self.prompt_id])
        )
        result = install.update_pack(installed, by_scheduler=True)
        self.assertTrue(result["applied"])
        for key in (self.skill_id, self.prompt_id):
            self.assertIn({"key": key, "reason": "deleted on this site"}, result["skipped"])
        self.assertFalse(frappe.db.exists("FAC Skill", {"skill_id": self.skill_id}))
        self.assertFalse(frappe.db.exists("Prompt Template", {"prompt_id": self.prompt_id}))
        self.assertEqual(sorted(self.opted_out_rows(installed)), sorted([self.skill_id, self.prompt_id]))
        install.rollback_pack(installed)
        self.assertFalse(frappe.db.exists("FAC Skill", {"skill_id": self.skill_id}))

    def opted_out_rows(self, installed: str) -> list[str]:
        return [row.item_key for row in frappe.get_doc(INSTALLED, installed).items if row.opted_out]

    def test_deleted_page_stays_deleted_through_later_updates_and_rollback(self):
        installed = self.installed_with_auto_update()
        # The admin deletes the installed page in Desk.
        frappe.delete_doc("FAC Page", self.slug)
        for version, commit in (("1.1.0", "c2"), ("1.2.0", "c3")):
            self.resync(self.pack_files(version=version, skill_body=f"Body {version}"), commit=commit)
            result = install.update_pack(installed, by_scheduler=True)
            self.assertTrue(result["applied"], commit)
            self.assertIn({"key": self.slug, "reason": "deleted on this site"}, result["skipped"])
            self.assertFalse(frappe.db.exists("FAC Page", self.slug), commit)
            self.assertEqual(self.opted_out_rows(installed), [self.slug])
        install.rollback_pack(installed)
        self.assertEqual(self.skill().content, "Body 1.1.0")
        self.assertFalse(frappe.db.exists("FAC Page", self.slug))
        self.assertEqual(self.opted_out_rows(installed), [self.slug])
        self.assertNotIn(self.slug, install.uninstall_pack(installed))

    def installed_with_auto_update(self) -> str:
        installed = self.install()
        # The admin turns auto-update on for an added repo with set_auto_update.
        frappe.db.set_value("FAC Marketplace Repo", self.repo, "auto_update", 1)
        return installed

    def test_update_refuses_a_commit_other_than_the_previewed_one(self):
        installed = self.install()
        self.resync(self.pack_files(version="1.1.0", script="console.log('v2');"), commit="c2")
        self.assertEqual(install.preview_update(installed)["to_commit"], "c2")
        # A sync lands between the admin's preview and their confirmation.
        self.resync(self.pack_files(version="1.2.0", reads=["ToDo", "Note"]), commit="c3")
        with self.assertRaises(frappe.ValidationError) as caught:
            install.update_pack(installed, confirmed_commit="c2")
        self.assertIn("changed since you previewed", str(caught.exception))
        self.assertEqual(frappe.db.get_value(INSTALLED, installed, "installed_commit"), "c1")
        install.update_pack(installed, confirmed_commit="c3")
        self.assertEqual(frappe.db.get_value(INSTALLED, installed, "installed_commit"), "c3")

    def test_widening_update_needs_confirmation(self):
        installed = self.install()
        self.resync(self.pack_files(version="1.1.0", reads=["ToDo", "Note"]), commit="c2")
        with self.assertRaises(frappe.ValidationError) as caught:
            install.update_pack(installed)
        self.assertIn("would read or change more: Todo board", str(caught.exception))
        self.assertNotIn("new pages", str(caught.exception))
        self.assertEqual(frappe.db.get_value(INSTALLED, installed, "installed_commit"), "c1")
        install.update_pack(installed, confirmed_commit="c2")
        self.assertEqual(frappe.parse_json(self.page().manifest)["reads"], ["ToDo", "Note"])

    def test_widening_rollback_needs_confirmation(self):
        installed = self.install(files=self.pack_files(reads=["ToDo", "Note"]))
        self.resync(self.pack_files(version="1.1.0", reads=["ToDo"]), commit="c2")
        install.update_pack(installed)
        preview = install.preview_rollback(installed)
        self.assertEqual(
            (preview["to_commit"], preview["to_version"], preview["widens"]), ("c1", "1.0.0", True)
        )
        self.assertIn("Reads Note", preview["widened_pages"][0]["describe"])
        with self.assertRaises(frappe.ValidationError):
            install.rollback_pack(installed)
        self.assertEqual(frappe.db.get_value(INSTALLED, installed, "installed_commit"), "c2")
        with self.assertRaises(frappe.ValidationError):
            install.rollback_pack(installed, confirmed_commit="c2")
        install.rollback_pack(installed, confirmed_commit="c1")
        self.assertEqual(frappe.parse_json(self.page().manifest)["reads"], ["ToDo", "Note"])

    def test_another_system_manager_can_update_and_uninstall(self):
        installed = self.install()
        other = self.make_throwaway_user("tq3c-admin2", roles=("System Manager",))
        self.resync(
            self.pack_files(version="1.1.0", skill_body="New body", template="Summarise for {{ user }} now."),
            commit="c2",
        )
        self.addCleanup(frappe.set_user, "Administrator")
        frappe.set_user(other)
        install.update_pack(installed)
        self.assertEqual(self.skill().content, "New body")
        self.assertEqual(self.prompt().template_content, "Summarise for {{ user }} now.")
        self.assertEqual(self.skill().owner_user, "Administrator")
        prompt_name, skill_name = self.prompt().name, self.skill().name
        deleted = install.uninstall_pack(installed)
        self.assertEqual(sorted(deleted), sorted([self.slug, prompt_name, skill_name]))


class TestMarketplaceAutoUpdate(MarketplaceInstallCase):
    def installed_with_update(self, auto_update: int, **changes) -> str:
        installed = self.install()
        # The admin turns auto-update on for an added repo with set_auto_update.
        frappe.db.set_value("FAC Marketplace Repo", self.repo, "auto_update", auto_update)
        self.resync(self.pack_files(version="1.1.0", **changes), commit="c2")
        self.assertEqual(self.status(installed), "Update available")
        return installed

    def test_auto_update_applies_non_widening(self):
        installed = self.installed_with_update(1, script="console.log('v2');")
        install.auto_update_all()
        self.assertEqual(self.page().script, "console.log('v2');")
        self.assertEqual(frappe.db.get_value(INSTALLED, installed, "installed_commit"), "c2")

    def test_auto_update_skips_widening(self):
        installed = self.installed_with_update(1, script="console.log('v2');", reads=["ToDo", "Note"])
        result = install.update_pack(installed, by_scheduler=True)
        self.assertEqual(result, {"applied": False, "reason": "manifest widens"})
        install.auto_update_all()
        self.assertNotEqual(self.page().script, "console.log('v2');")
        self.assertEqual(frappe.db.get_value(INSTALLED, installed, "installed_commit"), "c1")

    def test_auto_update_off_repo_untouched(self):
        installed = self.installed_with_update(0, script="console.log('v2');")
        install.auto_update_all()
        self.assertEqual(frappe.db.get_value(INSTALLED, installed, "installed_commit"), "c1")

    def moved_back_after_update(self) -> str:
        """Installed at 1.1.0, then the repo's highest tag points at content still marked 1.0.0."""
        installed = self.installed_with_update(1, script="console.log('v2');")
        install.auto_update_all()
        self.resync(self.pack_files(version="1.0.0"), commit="c3")
        return installed

    def assert_still_on_the_newer_version(self, installed: str) -> None:
        record = frappe.get_doc(INSTALLED, installed)
        self.assertEqual((record.installed_commit, record.installed_version), ("c2", "1.1.0"))
        self.assertEqual(self.page().script, "console.log('v2');")

    def test_auto_update_never_installs_an_older_version(self):
        installed = self.moved_back_after_update()
        self.assertEqual(self.status(installed), "Installed")
        install.auto_update_all()
        self.assert_still_on_the_newer_version(installed)

    def test_a_status_left_from_before_cannot_install_an_older_version(self):
        installed = self.moved_back_after_update()
        # A site marked it under the old rule, and keeps the mark until a sync reaches the host.
        frappe.db.set_value(INSTALLED, installed, "status", "Update available")
        install.auto_update_all()
        with self.assertRaises(frappe.ValidationError):
            install.update_pack(installed)
        self.assert_still_on_the_newer_version(installed)

    def test_sync_all_runs_auto_update_after_syncing(self):
        with (
            patch("frappe_assistant_core.marketplace.sync.sync_repo", autospec=True),
            patch("frappe_assistant_core.marketplace.install.auto_update_all", autospec=True) as auto,
        ):
            sync.sync_all()
        auto.assert_called_once_with()


class TestMarketplaceRollbackHold(MarketplaceInstallCase):
    def rolled_back_on_auto_update(self) -> str:
        installed = self.install()
        # The admin turns auto-update on for an added repo with set_auto_update; the official repo
        # is seeded with it on.
        frappe.db.set_value("FAC Marketplace Repo", self.repo, "auto_update", 1)
        self.resync(self.pack_files(version="1.1.0", skill_body="Bad release"), commit="c2")
        install.auto_update_all()
        self.assertEqual(self.skill().content, "Bad release")
        install.rollback_pack(installed)
        return installed

    def test_auto_update_does_not_reapply_the_commit_rolled_back_from(self):
        installed = self.rolled_back_on_auto_update()
        record = frappe.get_doc(INSTALLED, installed)
        self.assertEqual((record.installed_commit, record.held_commit), ("c1", "c2"))
        self.assertEqual(record.status, "Update available")
        install.auto_update_all()
        self.assertEqual(frappe.db.get_value(INSTALLED, installed, "installed_commit"), "c1")
        self.assertNotEqual(self.skill().content, "Bad release")

    def test_auto_update_resumes_when_a_newer_commit_appears(self):
        installed = self.rolled_back_on_auto_update()
        self.resync(self.pack_files(version="1.2.0", skill_body="Fixed release"), commit="c3")
        install.auto_update_all()
        record = frappe.get_doc(INSTALLED, installed)
        self.assertEqual((record.installed_commit, record.held_commit), ("c3", None))
        self.assertEqual(self.skill().content, "Fixed release")

    def test_admin_can_still_update_to_the_held_commit_by_hand(self):
        installed = self.rolled_back_on_auto_update()
        install.update_pack(installed, confirmed_commit="c2")
        record = frappe.get_doc(INSTALLED, installed)
        self.assertEqual((record.installed_commit, record.held_commit), ("c2", None))

    def test_roll_back_is_not_offered_after_a_rollback(self):
        installed = self.rolled_back_on_auto_update()
        listed = next(p for p in api.list_packs(repo=self.repo) if p.installed == installed)
        self.assertFalse(listed.can_roll_back)
        with self.assertRaises(frappe.ValidationError):
            install.preview_rollback(installed)
        with self.assertRaises(frappe.ValidationError):
            install.rollback_pack(installed)
        self.assertEqual(frappe.db.get_value(INSTALLED, installed, "installed_commit"), "c1")


class TestMarketplaceBlockedItems(MarketplaceInstallCase):
    """A blocked pack's skills and prompts stop reaching FACO and MCP clients until it is unblocked."""

    def served_to(self, user: str) -> tuple[set[str], set[str]]:
        """Skill and prompt ids the MCP listing paths give ``user``."""
        self.addCleanup(frappe.set_user, "Administrator")
        frappe.set_user(user)
        skills = {s.skill_id for s in SkillManager().get_user_accessible_skills() if s.status == "Published"}
        prompts = {p.prompt_id for p in PromptTemplateManager().get_user_accessible_prompts()}
        frappe.set_user("Administrator")
        return skills, prompts

    def assert_served(self, served: bool) -> None:
        reader = self.make_desk_user("tq3c-reader")
        skills, prompts = self.served_to(reader)
        self.assertEqual(self.skill_id in skills, served)
        self.assertEqual(self.prompt_id in prompts, served)
        # The installing admin owns both records; owners see their own drafts, not suspended items.
        own_prompts = {p.prompt_id for p in PromptTemplateManager().get_user_accessible_prompts()}
        self.assertEqual(self.prompt_id in own_prompts, served)
        self.assertEqual(bool(SkillManager().get_accessible_skill(self.skill_id)), served)
        self.assertEqual(
            bool(_get_prompt_from_database(self.prompt_id, {"user": "x"}, PromptTemplateManager())), served
        )

    def entry(self, **extra) -> dict:
        return {"repo_url": self.added_url, "pack_id": "ops-basics", "reason": "Tq3c leak", **extra}

    def test_blocking_stops_serving_skills_and_prompts_and_unblocking_restores_them(self):
        installed = self.install()
        self.assert_served(True)
        self.block(self.entry(commit="c1"))
        self.assertEqual(self.status(installed), "Blocked")
        self.assertEqual((self.skill().status, self.prompt().status), ("Deprecated", "Archived"))
        self.assert_served(False)
        self.block()
        self.assertEqual(self.status(installed), "Installed")
        self.assertEqual((self.skill().status, self.prompt().status), ("Published", "Published"))
        self.assert_served(True)

    def test_unblocking_restores_the_status_the_admin_had_set(self):
        self.install()
        # The admin set the prompt back to Draft from Desk before the block arrived.
        prompt = self.prompt()
        prompt.status = "Draft"
        prompt.save()
        self.block(self.entry(commit="c1"))
        self.assertEqual(self.prompt().status, "Archived")
        self.block()
        self.assertEqual((self.skill().status, self.prompt().status), ("Published", "Draft"))

    def test_an_item_that_will_not_save_is_suspended_anyway_and_the_pack_stays_blocked(self):
        installed = self.install()
        # A legacy prompt that today's validation refuses: its save raises however it is reached.
        refusal = frappe.ValidationError("tq3c legacy prompt")
        with (
            patch.object(PromptTemplate, "validate", autospec=True, side_effect=refusal),
            patch("frappe.log_error", autospec=True) as logged,
        ):
            self.block(self.entry(commit="c1"))
            self.assertEqual(self.status(installed), "Blocked")
            self.assertEqual((self.skill().status, self.prompt().status), ("Deprecated", "Archived"))
            self.assertTrue(logged.called)
            self.block()
            self.assertEqual((self.skill().status, self.prompt().status), ("Published", "Published"))
        self.assertEqual(self.status(installed), "Installed")

    def test_the_update_that_fixes_a_blocked_pack_restores_its_items(self):
        installed = self.install()
        v1_skill = frappe.db.get_value("FAC Skill", self.skill().name, "content_hash")
        self.resync(self.pack_files(version="1.1.0", skill_body="Fixed body"), commit="c2")
        self.block(self.entry(content_hash=v1_skill))
        self.assertEqual(self.status(installed), "Blocked")
        self.assert_served(False)
        install.update_pack(installed)
        self.assertEqual(self.status(installed), "Installed")
        self.assertEqual((self.skill().status, self.skill().content), ("Published", "Fixed body"))
        self.assert_served(True)


class TestMarketplaceInstallEndpoints(MarketplaceInstallCase):
    def test_endpoints_install_and_uninstall(self):
        pack = self.synced_pack()
        self.assertEqual(api.preview_install(pack)["version"], "1.0.0")
        installed = api.install_pack(pack, "c1", {self.slug: ["System Manager"]})["installed"]
        self.assertEqual(api.preview_update(installed)["added"], [])
        self.assertIn(self.slug, api.uninstall_pack(installed))

    def test_list_packs_names_the_installed_record(self):
        pack = self.synced_pack()
        listed = next(p for p in api.list_packs(repo=self.repo) if p.name == pack)
        self.assertEqual((listed.installed, listed.can_roll_back), (None, False))

        installed = api.install_pack(pack, "c1", {self.slug: []})["installed"]
        listed = next(p for p in api.list_packs(repo=self.repo) if p.name == pack)
        self.assertEqual((listed.installed, listed.can_roll_back), (installed, False))

        self.resync(self.pack_files(version="1.1.0", script="console.log('v2');"), commit="c2")
        api.update_pack(installed)
        listed = next(p for p in api.list_packs(repo=self.repo) if p.name == pack)
        self.assertTrue(listed.can_roll_back)

    def test_installed_pack_describes_the_installed_version_not_the_catalogue(self):
        installed = self.install()
        self.resync(self.pack_files(version="1.1.0", reads=["ToDo", "Note"]), commit="c2")
        self.assertIn("Reads Note", api.preview_install(self.synced_pack_name())["pages"][0]["describe"])

        contents = api.installed_pack(installed)
        self.assertEqual((contents["version"], contents["commit"]), ("1.0.0", "c1"))
        page = contents["pages"][0]
        self.assertEqual(page["slug"], self.slug)
        self.assertEqual(page["description"], "Edit todo descriptions in place.")
        self.assertTrue(all(item["description"] for item in contents["items"]), contents["items"])
        self.assertIn("Reads ToDo", page["describe"])
        self.assertNotIn("Reads Note", page["describe"])
        links = [page["source_url"]] + [item["source_url"] for item in contents["items"]]
        self.assertTrue(links and all("/c1/" in url for url in links), links)
        self.assertEqual(
            sorted(item["key"] for item in contents["items"]), sorted([self.skill_id, self.prompt_id])
        )

    def synced_pack_name(self) -> str:
        return frappe.db.get_value("FAC Marketplace Pack", {"repo": self.repo, "pack_id": "ops-basics"})

    def test_installed_pack_names_exactly_what_uninstall_deletes(self):
        installed = self.install()
        # A local copy is the admin's own record and leaves the pack's source in place.
        api.make_local_copy("FAC Skill", self.skill().name)
        # The admin deletes the installed page in Desk; its row is not marked opted out until an update.
        frappe.delete_doc("FAC Page", self.slug)

        records = api.installed_pack(installed)["records"]
        deletable = sorted(r["name"] for r in records if r["deletable"])
        page = next(r for r in records if r["doctype"] == "FAC Page")
        self.assertFalse(page["deletable"])
        self.assertEqual(deletable, sorted([self.skill().name, self.prompt().name]))
        self.assertEqual(sorted(api.uninstall_pack(installed)), deletable)

    def test_install_refuses_a_role_this_site_does_not_have(self):
        pack = self.synced_pack()
        with self.assertRaisesRegex(frappe.ValidationError, "tq3c-no-such-role"):
            api.install_pack(pack, "c1", {self.slug: ["System Manager", "tq3c-no-such-role"]})
        self.assertFalse(frappe.db.exists(INSTALLED, {"repo": self.repo, "pack_id": "ops-basics"}))

    def test_endpoints_refuse_non_admin(self):
        outsider = self.make_desk_user("tq3c-outsider")
        pack = self.synced_pack()
        calls = (
            lambda: api.preview_install(pack),
            lambda: api.install_pack(pack, "c1", {}),
            lambda: api.preview_update("x"),
            lambda: api.preview_rollback("x"),
            lambda: api.update_pack("x"),
            lambda: api.rollback_pack("x"),
            lambda: api.uninstall_pack("x"),
            lambda: api.installed_pack("x"),
            lambda: api.skipped_ar_packs(),
        )
        self.addCleanup(frappe.set_user, "Administrator")
        frappe.set_user(outsider)
        for call in calls:
            with self.assertRaises(frappe.PermissionError):
                call()
