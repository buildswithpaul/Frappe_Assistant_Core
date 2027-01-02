# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""Tests for syncing marketplace repos into the catalogue, the block list and the repo endpoints."""

import json
from unittest.mock import patch

import frappe

from frappe_assistant_core.marketplace import api, fetch, sync
from frappe_assistant_core.marketplace.fetch import FetchError, ResolvedRef, canonical_url
from frappe_assistant_core.marketplace.hashing import content_hash
from frappe_assistant_core.marketplace.seed import ensure_official_repo
from frappe_assistant_core.marketplace.sync import sync_all, sync_repo
from frappe_assistant_core.tests.base_test import BaseAssistantTest
from frappe_assistant_core.tests.test_marketplace_format import load_fixture

PACK_PATH = "packs/ops-basics/pack.json"
PAGE_DIR = "packs/ops-basics/pages/todo-board/"
PAGE_PATH = f"{PAGE_DIR}page.json"


def repo_files(version="1.0.0", min_fac="3.0.0", blocklist=None, reads=None) -> dict[str, bytes]:
    files = load_fixture()
    pack = json.loads(files[PACK_PATH])
    pack.update(version=version, min_fac_version=min_fac)
    files[PACK_PATH] = json.dumps(pack).encode()
    if reads:
        page = json.loads(files[PAGE_PATH])
        page["manifest"]["reads"] = reads
        files[PAGE_PATH] = json.dumps(page).encode()
    if blocklist is not None:
        files["blocklist.json"] = json.dumps({"entries": blocklist}).encode()
    return files


class MarketplaceSyncCase(BaseAssistantTest):
    def serve(self, files: dict[str, bytes], commit="c1"):
        """Make syncs see `files` at `commit`; calling again swaps the served repo.

        Production gets both from the host's archive; the fake applies the caller's own
        `wanted` predicate so the file filter in sync is exercised too.
        """
        self.served = (files, commit)
        if getattr(self, "serving", False):
            return
        self.serving = True
        fakes = {
            "resolve_ref": lambda addr, ref: ResolvedRef(self.served[1], "main"),
            "fetch_files": lambda addr, sha, wanted: {p: b for p, b in self.served[0].items() if wanted(p)},
        }
        for target, fake in fakes.items():
            patcher = patch(f"frappe_assistant_core.marketplace.fetch.{target}", autospec=True)
            patcher.start().side_effect = fake
            self.addCleanup(patcher.stop)

    def setUp(self):
        super().setUp()
        # The class shares one transaction, so each test needs its own repo URL.
        self.added_url = f"https://github.com/tq3c-{frappe.generate_hash(length=8)}/fixture"

    def make_repo(self) -> str:
        doc = frappe.get_doc({"doctype": "FAC Marketplace Repo", "url": self.added_url, "title": "tq3c repo"})
        return doc.insert().name

    def catalogue(self, repo: str) -> list[str]:
        return frappe.get_all("FAC Marketplace Pack", filters={"repo": repo}, pluck="pack_id")

    def install_directly(self, repo: str, commit="c1", version="1.0.0", status="Installed") -> str:
        # Task 5's install creates this row in production; the sync logic only reads it.
        return (
            frappe.get_doc(
                {
                    "doctype": "FAC Installed Pack",
                    "repo": repo,
                    "pack_id": "ops-basics",
                    "title": "Ops Basics",
                    "status": status,
                    "installed_commit": commit,
                    "installed_version": version,
                }
            )
            .insert()
            .name
        )

    def installed_status(self, name: str) -> str:
        return frappe.db.get_value("FAC Installed Pack", name, "status")


class TestMarketplaceSync(MarketplaceSyncCase):
    def test_sync_creates_catalogue(self):
        self.serve(repo_files())
        repo = self.make_repo()
        result = sync_repo(repo)
        self.assertEqual(result["status"], "Synced")
        self.assertEqual(result["packs"], 1)
        row = frappe.get_doc("FAC Marketplace Pack", {"repo": repo, "pack_id": "ops-basics"})
        self.assertEqual(row.commit, "c1")
        self.assertEqual(row.category, "General")
        self.assertEqual(frappe.parse_json(row.item_counts), {"skills": 1, "prompts": 1, "pages": 1})
        page = frappe.parse_json(row.metadata)["pages"][0]
        self.assertNotIn("preview", page)
        self.assertTrue(page["html"])
        self.assertFalse(row.invalid_reason)
        self.assertEqual(frappe.db.get_value("FAC Marketplace Repo", repo, "sync_status"), "Synced")

    def test_sync_ignores_unlisted_pack_folders(self):
        files = repo_files()
        files["packs/sneaky/pack.json"] = b'{"id": "sneaky", "title": "S", "version": "1"}'
        self.serve(files)
        repo = self.make_repo()
        sync_repo(repo)
        self.assertEqual(self.catalogue(repo), ["ops-basics"])

    def test_sync_error_keeps_catalogue(self):
        self.serve(repo_files())
        repo = self.make_repo()
        sync_repo(repo)
        fetch.fetch_files.side_effect = FetchError("host down")
        result = sync_repo(repo)
        self.assertEqual(result["status"], "Error")
        self.assertEqual(len(self.catalogue(repo)), 1)
        self.assertEqual(frappe.db.get_value("FAC Marketplace Repo", repo, "sync_status"), "Error")
        self.assertEqual(frappe.db.get_value("FAC Marketplace Repo", repo, "sync_error"), "host down")

    def test_sync_removes_packs_no_longer_listed(self):
        self.serve(repo_files())
        repo = self.make_repo()
        sync_repo(repo)
        files = {"fac-marketplace.json": json.dumps({"format": 1, "name": "x", "packs": []}).encode()}
        self.serve(files, commit="c2")
        sync_repo(repo)
        self.assertEqual(self.catalogue(repo), [])

    def test_sync_marks_update_available(self):
        self.serve(repo_files())
        repo = self.make_repo()
        sync_repo(repo)
        installed = self.install_directly(repo)
        self.serve(repo_files(version="1.0.0"), commit="c2")
        sync_repo(repo)
        self.assertEqual(self.installed_status(installed), "Installed")  # same version: no update
        self.serve(repo_files(version="1.1.0"), commit="c3")
        sync_repo(repo)
        self.assertEqual(self.installed_status(installed), "Update available")

    def test_only_a_newer_version_is_an_update(self):
        self.serve(repo_files(version="1.9.0"))
        repo = self.make_repo()
        installed = self.install_directly(repo, version="1.9.0")
        sync_repo(repo)
        self.serve(repo_files(version="1.10.0"), commit="c2")
        sync_repo(repo)
        self.assertEqual(self.installed_status(installed), "Update available")  # compared as numbers
        self.serve(repo_files(version="1.8.0"), commit="c3")
        sync_repo(repo)
        self.assertEqual(self.installed_status(installed), "Installed")

    def test_a_version_that_cannot_be_compared_makes_the_pack_invalid(self):
        self.serve(repo_files(version="spring release"))
        repo = self.make_repo()
        sync_repo(repo)
        reason = frappe.db.get_value("FAC Marketplace Pack", {"repo": repo}, "invalid_reason")
        self.assertIn("spring release", reason)

    def test_sync_marks_incompatible_pack(self):
        self.serve(repo_files(min_fac="99.0.0"))
        repo = self.make_repo()
        installed = self.install_directly(repo)
        sync_repo(repo)
        self.assertEqual(self.installed_status(installed), "Incompatible")
        row = frappe.get_doc("FAC Marketplace Pack", {"repo": repo, "pack_id": "ops-basics"})
        self.assertIn("99.0.0", row.invalid_reason)

    def test_unparsable_min_fac_version_is_invalid(self):
        self.serve(repo_files(min_fac="soon"))
        repo = self.make_repo()
        sync_repo(repo)
        reason = frappe.db.get_value("FAC Marketplace Pack", {"repo": repo}, "invalid_reason")
        self.assertIn("soon", reason)

    def test_denied_manifest_marks_pack_invalid(self):
        self.serve(repo_files(reads=["ToDo", "User"]))
        repo = self.make_repo()
        sync_repo(repo)
        reason = frappe.db.get_value("FAC Marketplace Pack", {"repo": repo}, "invalid_reason")
        self.assertIn("User", reason)

    def test_blocklist_marks_installed_pack_blocked(self):
        entry = {
            "repo_url": self.added_url.upper(),
            "pack_id": "ops-basics",
            "commit": "c1",
            "reason": "Pulled",
        }
        added = self.make_repo()
        self.serve(repo_files())
        sync_repo(added)
        installed = self.install_directly(added)
        official = ensure_official_repo()
        self.serve(repo_files(blocklist=[entry]), commit="o1")
        sync_repo(official)
        self.assertEqual(self.installed_status(installed), "Blocked")
        row = frappe.get_doc("FAC Marketplace Pack", {"repo": added, "pack_id": "ops-basics"})
        self.assertEqual((row.blocked, row.block_reason), (1, "Pulled"))

    def test_blocklist_from_added_repo_ignored(self):
        added = self.make_repo()
        entry = {"repo_url": self.added_url, "pack_id": "ops-basics", "reason": "Self block"}
        self.serve(repo_files(blocklist=[entry]))
        sync_repo(added)
        self.assertEqual(frappe.db.get_value("FAC Marketplace Pack", {"repo": added}, "blocked"), 0)

    def test_sync_all_continues_after_an_unexpected_error(self):
        official = ensure_official_repo()
        added = self.make_repo()
        self.serve(repo_files())
        real = sync.sync_repo

        def explode_for_official(repo):
            if repo == official:
                raise ValueError("title too long")
            return real(repo)

        with patch("frappe_assistant_core.marketplace.sync.sync_repo", autospec=True) as synced:
            synced.side_effect = explode_for_official
            sync_all()
        self.assertEqual(frappe.db.get_value("FAC Marketplace Repo", official, "sync_status"), "Error")
        self.assertEqual(frappe.db.get_value("FAC Marketplace Repo", added, "sync_status"), "Synced")

    def test_sync_all_syncs_official_first(self):
        official = ensure_official_repo()
        added = self.make_repo()
        self.serve(repo_files())
        with patch("frappe_assistant_core.marketplace.sync.sync_repo", autospec=True) as synced:
            sync_all()
        names = [call.args[0] for call in synced.call_args_list]
        self.assertLess(names.index(official), names.index(added))


class TestMarketplaceBlocklist(MarketplaceSyncCase):
    def block(self, *entries) -> str:
        """Serve an official repo whose block list is `entries`, sync it, return its name."""
        official = ensure_official_repo()
        self.serve(repo_files(blocklist=list(entries)), commit="o1")
        sync_repo(official)
        return official

    def entry(self, **extra) -> dict:
        return {"repo_url": self.added_url, "pack_id": "ops-basics", "reason": "Pulled", **extra}

    def blocked(self, repo: str) -> int:
        return frappe.db.get_value("FAC Marketplace Pack", {"repo": repo, "pack_id": "ops-basics"}, "blocked")

    def test_invalid_manifest_pack_is_listed_and_blocklist_still_applies(self):
        added = self.make_repo()
        self.serve(repo_files())
        sync_repo(added)
        files = repo_files(blocklist=[self.entry()])
        page = json.loads(files[PAGE_PATH])
        page["manifest"]["writes"] = "ToDo"
        files[PAGE_PATH] = json.dumps(page).encode()
        files["packs/other/pack.json"] = json.dumps(
            {"id": "other", "title": "Other", "version": "1"}
        ).encode()
        root = json.loads(files["fac-marketplace.json"])
        root["packs"].append("other")
        files["fac-marketplace.json"] = json.dumps(root).encode()
        official = ensure_official_repo()
        self.serve(files, commit="o1")
        result = sync_repo(official)
        self.assertEqual(result["status"], "Synced")
        invalid = frappe.db.get_value(
            "FAC Marketplace Pack", {"repo": official, "pack_id": "ops-basics"}, "invalid_reason"
        )
        self.assertIn("page.json", invalid)
        self.assertEqual(
            frappe.db.get_value(
                "FAC Marketplace Pack", {"repo": official, "pack_id": "other"}, "invalid_reason"
            ),
            None,
        )
        self.assertEqual(self.blocked(added), 1)

    def official_with_a_broken_item(self, path: str, content: bytes) -> tuple[str, str]:
        """An official repo whose ops-basics pack has one malformed file, next to a sound pack.

        The block list names the added repo's pack; return (official, added).
        """
        added = self.make_repo()
        self.serve(repo_files())
        sync_repo(added)
        files = repo_files(blocklist=[self.entry()])
        files[path] = content
        files["packs/other/pack.json"] = json.dumps(
            {"id": "other", "title": "Other", "version": "1"}
        ).encode()
        root = json.loads(files["fac-marketplace.json"])
        root["packs"].append("other")
        files["fac-marketplace.json"] = json.dumps(root).encode()
        official = ensure_official_repo()
        self.serve(files, commit="o1")
        self.assertEqual(sync_repo(official)["status"], "Synced")
        return official, added

    def assert_only_ops_basics_invalid(self, official: str, text: str) -> None:
        reasons = dict(
            frappe.get_all(
                "FAC Marketplace Pack",
                filters={"repo": official},
                fields=["pack_id", "invalid_reason"],
                as_list=True,
            )
        )
        self.assertIn(text, reasons["ops-basics"] or "")
        self.assertIsNone(reasons["other"])

    def test_malformed_skill_marks_its_pack_invalid_and_blocklist_still_applies(self):
        official, added = self.official_with_a_broken_item(
            "packs/ops-basics/skills/daily-review.md", b"no front matter here"
        )
        self.assert_only_ops_basics_invalid(official, "daily-review.md needs YAML front matter")
        self.assertEqual(self.blocked(added), 1)

    def test_malformed_prompt_marks_its_pack_invalid_and_blocklist_still_applies(self):
        official, added = self.official_with_a_broken_item(
            "packs/ops-basics/prompts/summarise-todos.json", b"{not json"
        )
        self.assert_only_ops_basics_invalid(official, "summarise-todos.json is not valid JSON")
        self.assertEqual(self.blocked(added), 1)

    def test_malformed_pack_json_marks_its_pack_invalid_and_blocklist_still_applies(self):
        official, added = self.official_with_a_broken_item(PACK_PATH, b'{"id": {"x": 1}}')
        self.assert_only_ops_basics_invalid(official, "id must be text")
        self.assertEqual(self.blocked(added), 1)

    def test_repo_added_after_official_sync_is_blocked_at_once(self):
        self.block(self.entry())
        added = self.make_repo()
        self.serve(repo_files())
        sync_repo(added)
        self.assertEqual(self.blocked(added), 1)

    def test_removing_an_entry_unblocks_catalogue_and_installed(self):
        added = self.make_repo()
        self.serve(repo_files())
        sync_repo(added)
        installed = self.install_directly(added)
        self.block(self.entry())
        self.assertEqual((self.blocked(added), self.installed_status(installed)), (1, "Blocked"))
        self.block()
        self.assertEqual((self.blocked(added), self.installed_status(installed)), (0, "Installed"))

    def test_commit_pinned_entry_stops_blocking_when_catalogue_moves_on(self):
        added = self.make_repo()
        self.serve(repo_files())
        sync_repo(added)
        self.block(self.entry(commit="c1"))
        self.assertEqual(self.blocked(added), 1)
        self.serve(repo_files(version="1.1.0"), commit="c2")
        sync_repo(added)
        self.assertEqual(self.blocked(added), 0)

    def test_hash_only_entry_blocks_a_catalogue_pack_nobody_installed(self):
        files = repo_files()
        page = json.loads(files[PAGE_PATH])
        # Computed from the fixture's own files, as an author of the block list would.
        page_dir = "packs/ops-basics/pages/todo-board/"
        digest = content_hash(
            "FAC Page",
            {
                "html": files[page_dir + "index.html"].decode(),
                "script": files[page_dir + "script.js"].decode(),
                "style": files[page_dir + "style.css"].decode(),
                "manifest": page["manifest"],
            },
        )
        added = self.make_repo()
        self.serve(files)
        sync_repo(added)
        self.block(self.entry(content_hash=digest))
        self.assertEqual(self.blocked(added), 1)
        self.block(self.entry(content_hash="0" * 64))
        self.assertEqual(self.blocked(added), 0)

    def test_sync_does_not_overwrite_blocked_installed_pack(self):
        added = self.make_repo()
        self.serve(repo_files())
        sync_repo(added)
        installed = self.install_directly(added)
        self.block(self.entry())
        self.serve(repo_files(version="2.0.0"), commit="c9")
        sync_repo(added)
        self.assertEqual(self.installed_status(installed), "Blocked")

    def test_entry_url_spelling_cannot_evade_matching(self):
        added = self.make_repo()
        self.serve(repo_files())
        sync_repo(added)
        path = self.added_url.removeprefix("https://github.com/")
        self.block(self.entry(repo_url=f"https://github.com//{path.upper()}.git/"))
        self.assertEqual(self.blocked(added), 1)

    def test_entry_with_unsupported_url_is_skipped_with_a_notice(self):
        official = ensure_official_repo()
        self.serve(repo_files(blocklist=[self.entry(repo_url="https://example.invalid/a/b")]), commit="o1")
        result = sync_repo(official)
        self.assertEqual(result["status"], "Synced")
        self.assertTrue(any("example.invalid" in notice for notice in result["notices"]))

    def test_sync_keeps_its_notices_on_the_repo(self):
        files = repo_files()
        del files[f"{PAGE_DIR}preview.png"]
        repo = self.make_repo()
        self.serve(files)
        sync_repo(repo)
        listed = next(r for r in api.list_repos() if r["name"] == repo)
        self.assertEqual(len(listed["sync_notices"]), 1)
        self.assertIn("preview.png", listed["sync_notices"][0])
        # The next clean sync clears them.
        self.serve(repo_files(), commit="c2")
        sync_repo(repo)
        listed = next(r for r in api.list_repos() if r["name"] == repo)
        self.assertEqual(listed["sync_notices"], [])


class TestMarketplaceRepoEndpoints(MarketplaceSyncCase):
    def test_canonical_url_follows_parse_url(self):
        for spelling in ("HTTPS://GitHub.com/Owner/Name.git/", "https://github.com//Owner//Name"):
            self.assertEqual(canonical_url(spelling), "https://github.com/owner/name")
        with self.assertRaises(FetchError):
            canonical_url("https://github.com:8443/owner/name")

    def test_add_repo_normalises_syncs_and_refuses_duplicates(self):
        self.serve(repo_files())
        mixed = self.added_url.replace("github.com/", "GitHub.com/") + ".git/"
        result = api.add_repo(mixed)
        self.assertEqual(result["status"], "Synced")
        self.assertEqual(frappe.db.get_value("FAC Marketplace Repo", result["repo"], "url"), self.added_url)
        self.assertEqual(frappe.db.get_value("FAC Marketplace Repo", result["repo"], "auto_update"), 0)
        with self.assertRaises(frappe.ValidationError):
            api.add_repo(self.added_url)

    def test_add_repo_refuses_non_github_gitlab(self):
        with self.assertRaises(frappe.ValidationError):
            api.add_repo("https://bitbucket.org/example/fixture")

    def test_remove_repo_with_installed_packs_refused(self):
        repo = self.make_repo()
        self.install_directly(repo)
        with self.assertRaises(frappe.ValidationError) as caught:
            api.remove_repo(repo)
        self.assertIn("Ops Basics", str(caught.exception))
        self.assertTrue(frappe.db.exists("FAC Marketplace Repo", repo))

    def test_remove_official_repo_refused(self):
        with self.assertRaises(frappe.ValidationError):
            api.remove_repo(ensure_official_repo())

    def test_remove_repo_deletes_catalogue(self):
        self.serve(repo_files())
        repo = self.make_repo()
        sync_repo(repo)
        api.remove_repo(repo)
        self.assertFalse(frappe.db.exists("FAC Marketplace Repo", repo))
        self.assertEqual(self.catalogue(repo), [])

    def test_list_packs_and_filters(self):
        self.serve(repo_files())
        repo = self.make_repo()
        sync_repo(repo)
        installed = self.install_directly(repo)
        packs = api.list_packs(repo=repo)
        self.assertEqual([p["pack_id"] for p in packs], ["ops-basics"])
        owner_and_name = self.added_url.removeprefix("https://github.com/")
        # The card's thumbnail: the first page's first preview, at the catalogue's commit.
        self.assertEqual(
            packs[0]["preview_url"],
            f"https://raw.githubusercontent.com/{owner_and_name}/c1/{PAGE_DIR}preview.png",
        )
        self.assertEqual(packs[0]["installed_status"], self.installed_status(installed))
        self.assertEqual(packs[0]["item_counts"]["pages"], 1)
        self.assertEqual(packs[0]["category"], "General")
        self.assertEqual(api.list_repos()[0]["is_official"], 1)

    def test_set_auto_update(self):
        repo = self.make_repo()
        api.set_auto_update(repo, True)
        self.assertEqual(frappe.db.get_value("FAC Marketplace Repo", repo, "auto_update"), 1)

    def test_endpoints_refuse_non_admin(self):
        # add_repo and sync_now would reach the host if the check let them through.
        self.serve(repo_files())
        outsider = self.make_desk_user("tq3c-outsider")
        repo = self.make_repo()
        calls = (
            lambda: api.list_repos(),
            lambda: api.list_packs(),
            lambda: api.add_repo(self.added_url),
            lambda: api.remove_repo(repo),
            lambda: api.set_auto_update(repo, True),
            lambda: api.sync_now(repo),
        )
        self.addCleanup(frappe.set_user, "Administrator")
        frappe.set_user(outsider)
        for call in calls:
            with self.subTest(call=call), self.assertRaises(frappe.PermissionError):
                call()
        self.assertFalse(fetch.resolve_ref.called)
