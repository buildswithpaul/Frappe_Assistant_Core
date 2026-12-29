# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""Tests for the marketplace repo parser, content hash and page manifest helpers."""

import copy
import hashlib
import json
import re
from pathlib import Path

import frappe

from frappe_assistant_core.marketplace import manifest as manifest_helpers
from frappe_assistant_core.marketplace.hashing import content_hash
from frappe_assistant_core.marketplace.repo_format import RepoFormatError, parse_repo
from frappe_assistant_core.tests.base_test import BaseAssistantTest

FIXTURE = Path(__file__).parent / "fixtures" / "marketplace_repo"
TODO_BOARD = "packs/ops-basics/pages/todo-board"

# Hard-coded on purpose: it is the Global Constraints list, not a copy of the code under test.
EXPECTED_DENIED = {
    "User",
    "Role",
    "Has Role",
    "DocPerm",
    "Custom DocPerm",
    "User Permission",
    "Server Script",
    "Client Script",
    "Webhook",
    "Notification",
    "Communication",
    "Email Account",
    "Custom Field",
    "Property Setter",
    "FAC Page",
    "FAC Skill",
    "Prompt Template",
    "FAC Marketplace Repo",
}

# Doctypes that run code in Desk or on a website, change who may do what, or send data out.
CODE_AND_EXFILTRATION_SAMPLE = (
    "Custom HTML Block",
    "Web Page",
    "Web Form",
    "Print Format",
    "Role Profile",
    "Module Profile",
    "DocShare",
    "Auto Email Report",
    "Report",
    "System Settings",
    "S3 Backup Settings",
    "Data Export",
    "OAuth Client",
    "Scheduled Job Type",
)


def load_fixture() -> dict[str, bytes]:
    # Task 3's fetch yields this same shape: repo-relative POSIX paths, archive folder stripped.
    return {
        path.relative_to(FIXTURE).as_posix(): path.read_bytes()
        for path in FIXTURE.rglob("*")
        if path.is_file()
    }


def manifest_with(**overrides) -> dict:
    base = {
        "reads": ["ToDo"],
        "writes": [{"method": "set_value", "doctype": "ToDo", "fields": ["description"]}],
        "requires": {"doctypes": ["ToDo"]},
    }
    return {**base, **overrides}


class TestMarketplaceFormat(BaseAssistantTest):
    def test_parses_fixture_repo(self):
        repo = parse_repo(load_fixture())

        self.assertEqual(repo.name, "Fixture Marketplace")
        self.assertEqual(len(repo.packs), 1)
        pack = repo.packs[0]
        self.assertEqual((pack.folder, pack.id, pack.version), ("ops-basics", "ops-basics", "1.0.0"))
        self.assertEqual(pack.requires, {"apps": ["erpnext"]})
        self.assertEqual(pack.category, "General")
        self.assertEqual(pack.pages[0].manifest["writes"][0]["fields"], ["description"])
        self.assertEqual(pack.pages[0].slug, "todo-board")
        self.assertEqual(pack.pages[0].preview_paths, [f"{TODO_BOARD}/preview.png"])
        self.assertEqual(pack.skills[0].skill_id, "daily-review")
        self.assertEqual(pack.skills[0].fields["linked_tool"], "list_documents")
        self.assertIn("overdue", pack.skills[0].fields["content"])
        self.assertEqual(pack.prompts[0].prompt_id, "summarise-todos")
        self.assertEqual(pack.prompts[0].fields["arguments"][0]["argument_name"], "user")
        self.assertEqual(repo.notices, [])

    def test_parses_blocklist_with_optional_keys(self):
        entries = parse_repo(load_fixture()).blocklist

        self.assertEqual([e.pack_id for e in entries], ["bad-pack", "worse-pack"])
        self.assertEqual((entries[0].commit, entries[0].content_hash), ("abc123", None))
        self.assertEqual((entries[1].commit, entries[1].content_hash), (None, "deadbeef"))

    def test_rejects_wrong_format_version(self):
        files = load_fixture()
        files["fac-marketplace.json"] = json.dumps({"format": 2, "name": "x", "packs": []}).encode()

        with self.assertRaises(RepoFormatError):
            parse_repo(files)

    def test_rejects_missing_or_unparsable_root_file(self):
        files = load_fixture()
        files["fac-marketplace.json"] = b"{not json"
        with self.assertRaises(RepoFormatError):
            parse_repo(files)

        del files["fac-marketplace.json"]
        with self.assertRaises(RepoFormatError):
            parse_repo(files)

    def assert_pack_problem(self, files: dict[str, bytes], text: str):
        """One malformed item makes its pack uninstallable; the repo itself still parses."""
        pack = parse_repo(files).packs[0]
        self.assertTrue(any(text in problem for problem in pack.problems), pack.problems)
        return pack

    def test_listed_pack_without_pack_json_is_a_pack_problem(self):
        files = load_fixture()
        del files["packs/ops-basics/pack.json"]

        pack = self.assert_pack_problem(files, "has no pack.json")
        self.assertEqual(pack.id, "ops-basics")

    def test_pack_missing_required_key_is_a_pack_problem(self):
        for key in ("id", "title", "version"):
            with self.subTest(key=key):
                files = load_fixture()
                pack = json.loads(files["packs/ops-basics/pack.json"])
                del pack[key]
                files["packs/ops-basics/pack.json"] = json.dumps(pack).encode()
                self.assert_pack_problem(files, f"is missing {key}")

    def test_unparsable_or_mistyped_pack_json_is_a_pack_problem(self):
        files = load_fixture()
        files["packs/ops-basics/pack.json"] = b"{not json"
        self.assertEqual(self.assert_pack_problem(files, "not valid JSON").id, "ops-basics")

        pack = json.loads(load_fixture()["packs/ops-basics/pack.json"])
        files["packs/ops-basics/pack.json"] = json.dumps({**pack, "id": {"x": 1}}).encode()
        self.assertEqual(self.assert_pack_problem(files, "id must be text").id, "ops-basics")

    def test_category_is_optional_text(self):
        files = load_fixture()
        pack = json.loads(files["packs/ops-basics/pack.json"])
        del pack["category"]
        files["packs/ops-basics/pack.json"] = json.dumps(pack).encode()
        self.assertIsNone(parse_repo(files).packs[0].category)

        files["packs/ops-basics/pack.json"] = json.dumps({**pack, "category": ["HR", "Payroll"]}).encode()
        self.assert_pack_problem(files, "category must be text")

    def test_unknown_item_folder_is_a_notice(self):
        files = load_fixture()
        files["packs/ops-basics/builder/x.json"] = b"{}"
        files["packs/ops-basics/builder/y.json"] = b"{}"

        repo = parse_repo(files)

        self.assertEqual(len(repo.notices), 1)
        self.assertIn("builder", repo.notices[0])

    def test_malformed_manifest_is_a_pack_problem(self):
        files = load_fixture()
        path = "packs/ops-basics/pages/todo-board/page.json"
        page = json.loads(files[path])
        page["manifest"]["writes"] = "ToDo"
        files[path] = json.dumps(page).encode()

        pack = parse_repo(files).packs[0]

        self.assertEqual(len(pack.problems), 1)
        self.assertIn("page.json", pack.problems[0])
        self.assertEqual(len(pack.pages), 1)

    def test_hash_is_stable_and_order_free(self):
        values = {
            "html": "<p>a</p>",
            "script": "x()",
            "style": "",
            "manifest": {"reads": ["A"], "writes": []},
        }
        reordered = {
            "manifest": {"writes": [], "reads": ["A"]},
            "style": "",
            "script": "x()",
            "html": "<p>a</p>",
        }

        self.assertEqual(content_hash("FAC Page", values), content_hash("FAC Page", reordered))
        changed = {**values, "script": "y()"}
        self.assertNotEqual(content_hash("FAC Page", values), content_hash("FAC Page", changed))

    def test_hash_ignores_fields_outside_the_content_set_and_counts_missing_as_none(self):
        base = {"title": "T", "description": "D", "template_content": "x", "rendering_engine": "Jinja2"}

        self.assertEqual(
            content_hash("Prompt Template", {**base, "name": "other", "arguments": None}),
            content_hash("Prompt Template", base),
        )

    def test_prompt_arguments_hash_keeps_order_and_only_known_keys(self):
        first = {"argument_name": "a", "argument_type": "string", "is_required": 1}
        second = {"argument_name": "b", "argument_type": "string", "is_required": 0}
        base = {"title": "T", "template_content": "x"}

        forward = content_hash("Prompt Template", {**base, "arguments": [first, second]})
        backward = content_hash("Prompt Template", {**base, "arguments": [second, first]})
        with_noise = content_hash(
            "Prompt Template", {**base, "arguments": [{**first, "name": "row1", "idx": 1}, second]}
        )

        self.assertNotEqual(forward, backward)
        self.assertEqual(forward, with_noise)

    def test_an_argument_without_choices_keeps_the_hash_of_earlier_releases(self):
        argument = {"argument_name": "a", "argument_type": "string", "is_required": 1}
        # The digest FAC 3.4 wrote on installed records, which carried no allowed_values.
        earlier = "31737967c60f48c4fe1226e458bc2106c21e921017f4f04045a1c3191b36903f"
        for unset in ({}, {"allowed_values": None}, {"allowed_values": ""}):
            with self.subTest(unset=unset):
                values = {"title": "T", "template_content": "x", "arguments": [{**argument, **unset}]}
                self.assertEqual(content_hash("Prompt Template", values), earlier)

    def test_widens(self):
        old = manifest_with()
        added_field = copy.deepcopy(old)
        added_field["writes"][0]["fields"].append("priority")
        removed_field = manifest_with(writes=[{"method": "set_value", "doctype": "ToDo", "fields": []}])
        new_method = manifest_with(
            writes=old["writes"] + [{"method": "delete", "doctype": "ToDo", "fields": []}]
        )

        self.assertTrue(manifest_helpers.widens(old, added_field))
        self.assertFalse(manifest_helpers.widens(old, removed_field))
        self.assertTrue(manifest_helpers.widens(old, new_method))
        self.assertTrue(manifest_helpers.widens(old, manifest_with(reads=["ToDo", "Task"])))
        self.assertFalse(manifest_helpers.widens(old, old))
        self.assertTrue(manifest_helpers.widens(None, old))

    def test_denied_in(self):
        self.assertEqual(manifest_helpers.denied_in(manifest_with(reads=["User"])), ["User"])
        written = manifest_with(writes=[{"method": "set_value", "doctype": "Role", "fields": []}])
        self.assertEqual(manifest_helpers.denied_in(written), ["Role"])
        self.assertEqual(manifest_helpers.denied_in(manifest_with()), [])

    def test_app_doctypes_are_denied_by_prefix(self):
        for doctype in (
            "FAC Installed Pack",
            "Assistant Core Settings",
            "Prompt Category",
            "Prompt Template Argument",
        ):
            self.assertTrue(manifest_helpers.is_denied(doctype), doctype)
            self.assertEqual(manifest_helpers.denied_in(manifest_with(reads=[doctype])), [doctype])
            written = manifest_with(writes=[{"method": "set_value", "doctype": doctype, "fields": []}])
            self.assertEqual(manifest_helpers.denied_in(written), [doctype])
        self.assertFalse(manifest_helpers.is_denied("ToDo"))
        self.assertFalse(manifest_helpers.is_denied("FACT Sheet"))

    def test_denylist_ignores_case_and_surrounding_spaces(self):
        for doctype in ("fac installed pack", " User", "USER ", "assistant core settings", "has role"):
            self.assertTrue(manifest_helpers.is_denied(doctype), doctype)
        self.assertEqual(manifest_helpers.denied_in(manifest_with(reads=[" User"])), [" User"])

    def test_every_doctype_this_app_ships_is_denied(self):
        shipped = set()
        for module in frappe.get_module_list("frappe_assistant_core"):
            module_path = Path(frappe.get_app_path("frappe_assistant_core", frappe.scrub(module)))
            for path in module_path.glob("doctype/*/*.json"):
                record = json.loads(path.read_text())
                if isinstance(record, dict) and record.get("doctype") == "DocType":
                    shipped.add(record["name"])
        self.assertIn("Prompt Template Argument", shipped)
        self.assertEqual(sorted(name for name in shipped if not manifest_helpers.is_denied(name)), [])

    def test_denied_doctypes_keep_the_global_constraints(self):
        self.assertLessEqual(EXPECTED_DENIED, set(manifest_helpers.DENIED_DOCTYPES))

    def test_doctypes_that_run_code_or_send_data_out_are_denied(self):
        for doctype in CODE_AND_EXFILTRATION_SAMPLE:
            with self.subTest(doctype=doctype):
                self.assertTrue(manifest_helpers.is_denied(doctype))
                written = manifest_with(writes=[{"method": "insert", "doctype": doctype, "fields": []}])
                self.assertEqual(manifest_helpers.denied_in(written), [doctype])

    def test_describe(self):
        lines = manifest_helpers.describe(
            manifest_with(
                writes=[
                    {"method": "set_value", "doctype": "ToDo", "fields": ["description"]},
                    {"method": "submit", "doctype": "Sales Order", "fields": []},
                ]
            )
        )

        self.assertEqual(lines, ["Reads ToDo", "Changes ToDo: description", "Submits Sales Order"])

    def test_denied_doctypes_match_the_bridge_list(self):
        source = (FIXTURE.parents[2] / "chat/frontend/src/utils/pageManifest.js").read_text()
        block = re.search(r"DENIED_DOCTYPES = new Set\(\[(.*?)\]\)", source, re.S).group(1)

        self.assertEqual(set(re.findall(r'"([^"]+)"', block)), set(manifest_helpers.DENIED_DOCTYPES))
        prefixes = re.search(r"DENIED_PREFIXES = \[(.*?)\]", source, re.S).group(1)
        self.assertEqual(re.findall(r'"([^"]+)"', prefixes), list(manifest_helpers.DENIED_PREFIXES))
        self.assertEqual(manifest_helpers.DENIED_PREFIXES, ("FAC ", "Assistant ", "Prompt "))

    def test_hash_matches_a_pinned_digest(self):
        values = {
            "title": "Café",
            "template_content": "x",
            "arguments": [{"argument_name": "a", "is_required": 1, "name": "ignored"}],
        }
        # Independent serialisation of the documented format, written out by hand.
        literal = (
            '{"arguments":[{"argument_name":"a","argument_type":null,"default_value":null,'
            '"description":null,"is_required":1}],"description":null,"rendering_engine":null,'
            '"template_content":"x","title":"Café"}'
        )

        self.assertEqual(
            content_hash("Prompt Template", values), hashlib.sha256(literal.encode("utf-8")).hexdigest()
        )

    def test_hash_is_the_same_for_manifest_dict_or_json_string(self):
        manifest = manifest_with()

        self.assertEqual(
            content_hash("FAC Page", {"html": "x", "manifest": manifest}),
            content_hash("FAC Page", {"html": "x", "manifest": json.dumps(manifest)}),
        )

    def test_non_text_skill_front_matter_is_a_pack_problem(self):
        files = load_fixture()
        path = "packs/ops-basics/skills/daily-review.md"
        files[path] = files[path].replace(
            b"description: Walk", b"description: 2026-12-10\ndescription2: Walk"
        )

        pack = self.assert_pack_problem(files, "description must be text")
        self.assertEqual((pack.skills, len(pack.prompts), len(pack.pages)), ([], 1, 1))

    def test_malformed_prompt_is_a_pack_problem(self):
        path = "packs/ops-basics/prompts/summarise-todos.json"
        choice_list = [{"argument_name": "user", "argument_type": "select", "allowed_values": ["a", "b"]}]
        changes = ({"arguments": "user"}, {"arguments": ["user"]}, {"title": 5}, {"arguments": choice_list})
        for change in changes:
            with self.subTest(change=change):
                files = load_fixture()
                files[path] = json.dumps({**json.loads(files[path]), **change}).encode()
                pack = self.assert_pack_problem(files, "summarise-todos.json")
                self.assertEqual(pack.prompts, [])

    def test_unparsable_prompt_or_page_json_is_a_pack_problem(self):
        files = load_fixture()
        files["packs/ops-basics/prompts/summarise-todos.json"] = b"\xef\xbb\xbf{"
        self.assert_pack_problem(files, "summarise-todos.json is not valid JSON")
        files = load_fixture()
        files["packs/ops-basics/pages/todo-board/page.json"] = b"[1]"
        self.assertEqual(self.assert_pack_problem(files, "page.json must contain").pages, [])

    def test_page_previews_are_listed_in_order(self):
        files = load_fixture()
        png = files[f"{TODO_BOARD}/preview.png"]
        for name in ("preview-3.png", "preview-2.png", "preview-4.png"):
            files[f"{TODO_BOARD}/{name}"] = png
        page = parse_repo(files).packs[0].pages[0]
        self.assertEqual(
            page.preview_paths,
            [f"{TODO_BOARD}/preview.png", f"{TODO_BOARD}/preview-2.png", f"{TODO_BOARD}/preview-3.png"],
        )

    def test_page_without_preview_is_noted(self):
        files = load_fixture()
        del files[f"{TODO_BOARD}/preview.png"]
        repo = parse_repo(files)
        self.assertEqual(repo.packs[0].pages[0].preview_paths, [])
        self.assertEqual(len(repo.notices), 1)
        self.assertIn("todo-board", repo.notices[0])
        self.assertIn("preview.png", repo.notices[0])

    def test_stray_entries_under_pages_are_notices(self):
        files = load_fixture()
        files["packs/ops-basics/pages/README.md"] = b"hello"
        files["packs/ops-basics/pages/.gitkeep"] = b""

        repo = parse_repo(files)

        self.assertEqual(len(repo.packs[0].pages), 1)
        self.assertEqual(len(repo.notices), 2)
