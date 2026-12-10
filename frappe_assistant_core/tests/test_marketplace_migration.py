# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""FAC Cloud tenants get the AR packs they had enabled from the official marketplace repo."""

from unittest.mock import create_autospec, patch

import frappe
from assistant_runtime_sdk.client import AssistantRuntimeClient
from frappe.cache_manager import clear_defaults_cache

from frappe_assistant_core.chat.api import init as chat_init
from frappe_assistant_core.chat.api.chat import messages
from frappe_assistant_core.marketplace import api, migration
from frappe_assistant_core.marketplace.install import uninstall_pack
from frappe_assistant_core.marketplace.seed import ensure_official_repo
from frappe_assistant_core.marketplace.sync import sync_repo
from frappe_assistant_core.patches.v3_5 import migrate_ar_packs_to_marketplace
from frappe_assistant_core.tests.test_marketplace_install import INSTALLED, MarketplaceInstallCase

CLIENT = "frappe_assistant_core.marketplace.migration.get_fac_cloud_client"


def ar_packs(*packs: tuple[str, bool]) -> dict:
    return {
        "packs": [
            {"pack_id": pack_id, "enabled": enabled, "eligible": True, "display_name": pack_id}
            for pack_id, enabled in packs
        ]
    }


class ClearsMigrationCaches:
    """Leave no migration state in the site's caches once the class's transaction is rolled back.

    `set_default` fills the shared defaults cache from inside the transaction, and a rollback does
    not touch that cache, so a later real request would read `pending` and run a real migration.
    """

    @classmethod
    def setUpClass(cls):
        # Registered before the parent's rollback cleanup so it runs after it (cleanups run LIFO).
        cls.addClassCleanup(cls.clear_caches)
        super().setUpClass()

    @staticmethod
    def clear_caches() -> None:
        # The same call on v15 (a Redis hash) and v16 (client_cache), unlike either cache's own API.
        clear_defaults_cache("__default")
        frappe.cache.delete_value([migration.THROTTLE_KEY, migration.LOCK_KEY])


class TestMarketplaceMigration(ClearsMigrationCaches, MarketplaceInstallCase):
    def setUp(self):
        super().setUp()
        self.official = ensure_official_repo()
        self.serve(self.pack_files(), commit="c1")
        self.client = create_autospec(AssistantRuntimeClient, instance=True)
        patcher = patch(CLIENT, return_value=self.client)
        patcher.start()
        self.addCleanup(patcher.stop)
        # The class shares one transaction, so an earlier test's install would still be here.
        self.uninstall_all()
        self.addCleanup(self.uninstall_all)

    def uninstall_all(self) -> None:
        for name in self.installed():
            uninstall_pack(name)

    def installed(self) -> list[str]:
        return frappe.get_all(
            INSTALLED, filters={"repo": self.official, "pack_id": "ops-basics"}, pluck="name"
        )

    def test_installs_enabled_packs_from_official_repo(self):
        self.client.list_packs.return_value = ar_packs(("ops-basics", True), ("retired-pack", True))

        self.assertEqual(migration.migrate(), migration.DONE)

        self.assertEqual(len(self.installed()), 1)
        self.assertEqual(frappe.db.get_value("FAC Page", self.slug, "marketplace_pack"), self.installed()[0])
        self.assertIn("System Manager", [row.role for row in self.page().roles])
        self.assertEqual(migration.state(), migration.DONE)

    def test_a_pack_the_tenant_had_switched_off_is_not_installed(self):
        self.client.list_packs.return_value = ar_packs(("ops-basics", False))

        self.assertEqual(migration.migrate(), migration.DONE)

        self.assertEqual(self.installed(), [])

    def test_running_twice_installs_once(self):
        self.client.list_packs.return_value = ar_packs(("ops-basics", True))

        migration.migrate()
        first = self.installed()
        self.assertEqual(migration.migrate(), migration.DONE)

        self.assertEqual(self.installed(), first)

    def test_a_pack_with_missing_requirements_is_skipped_not_fatal(self):
        self.serve(self.pack_files(requires={"apps": ["tq3c-no-such-app"]}), commit="c2")
        self.client.list_packs.return_value = ar_packs(("ops-basics", True))

        self.assertEqual(migration.migrate(), migration.DONE)

        self.assertEqual(self.installed(), [])

    def test_a_skipped_pack_is_shown_to_the_admin_until_it_is_installed(self):
        self.serve(self.pack_files(requires={"apps": ["tq3c-no-such-app"]}), commit="c2")
        self.client.list_packs.return_value = ar_packs(("ops-basics", True))
        migration.migrate()

        pack = frappe.db.get_value("FAC Marketplace Pack", {"repo": self.official, "pack_id": "ops-basics"})
        notices = api.skipped_ar_packs()
        self.assertEqual(
            [(n["pack_id"], n["pack"], n["title"]) for n in notices], [("ops-basics", pack, "Ops Basics")]
        )
        self.assertTrue(any("tq3c-no-such-app" in line for line in notices[0]["missing"]))

        # The admin installs the missing app; the next sync sees the pack without the requirement.
        self.serve(self.pack_files(), commit="c3")
        sync_repo(self.official)
        api.install_pack(pack, "c3", {})
        self.assertEqual(api.skipped_ar_packs(), [])
        self.assertEqual(frappe.parse_json(frappe.db.get_default(migration.SKIPPED_KEY)), [])

    def assert_skipped_for_good(self, reason: str) -> None:
        self.client.list_packs.return_value = ar_packs(("ops-basics", True))
        with patch("frappe.log_error", autospec=True) as log_error:
            self.assertEqual(migration.migrate(), migration.DONE)
        log_error.assert_not_called()
        self.assertEqual(self.installed(), [])
        notices = api.skipped_ar_packs()
        self.assertEqual([n["pack_id"] for n in notices], ["ops-basics"])
        self.assertTrue(any(reason in line for line in notices[0]["missing"]), notices)

    def test_a_blocked_pack_is_skipped_and_the_site_settles(self):
        url = frappe.db.get_value("FAC Marketplace Repo", self.official, "url")
        entry = {"repo_url": url, "pack_id": "ops-basics", "reason": "tq3c pulled by the marketplace"}
        self.serve(self.pack_files(blocklist=[entry]), commit="c2")

        self.assert_skipped_for_good("tq3c pulled by the marketplace")

    def test_a_pack_whose_page_reads_a_denied_doctype_is_skipped_and_the_site_settles(self):
        self.serve(self.pack_files(reads=["ToDo", "Comment"]), commit="c2")

        self.assert_skipped_for_good("Comment")

    def test_a_pack_whose_install_fails_leaves_the_site_pending(self):
        self.client.list_packs.return_value = ar_packs(("ops-basics", True))
        # A transient failure: the database or a lock raised during the install itself.
        with (
            patch.object(migration, "install_pack", autospec=True, side_effect=frappe.QueryTimeoutError),
            patch("frappe.log_error", autospec=True),
        ):
            self.assertEqual(migration.migrate(), migration.PENDING)
        self.assertEqual(self.installed(), [])
        self.assertEqual(migration.migrate(), migration.DONE)
        self.assertEqual(len(self.installed()), 1)

    def test_the_session_user_is_restored(self):
        self.client.list_packs.return_value = ar_packs(("ops-basics", True))
        user = self.make_throwaway_user("migration")
        frappe.set_user(user)
        self.addCleanup(frappe.set_user, "Administrator")

        migration.migrate()

        self.assertEqual(frappe.session.user, user)
        self.assertEqual(frappe.db.get_value(INSTALLED, self.installed()[0], "installed_by"), "Administrator")

    def test_unreachable_ar_leaves_pending(self):
        self.client.list_packs.return_value = None

        self.assertEqual(migration.migrate(), migration.PENDING)

        self.assertEqual(self.installed(), [])

    def test_a_failing_ar_call_leaves_pending(self):
        self.client.list_packs.side_effect = RuntimeError("AR is down")

        self.assertEqual(migration.migrate(), migration.PENDING)

    def test_an_unreachable_official_repo_leaves_pending(self):
        self.client.list_packs.return_value = ar_packs(("ops-basics", True))
        with patch.object(
            migration, "sync_repo", autospec=True, return_value={"status": "Error", "error": "down"}
        ):
            self.assertEqual(migration.migrate(), migration.PENDING)

    def test_no_fac_cloud_not_applicable(self):
        with patch(CLIENT, return_value=None):
            self.assertEqual(migration.migrate(), migration.NOT_APPLICABLE)

        self.assertEqual(migration.state(), migration.NOT_APPLICABLE)

    def test_the_patch_settles_a_site_without_fac_cloud(self):
        with patch(CLIENT, return_value=None):
            migrate_ar_packs_to_marketplace.execute()

        self.assertEqual(migration.state(), migration.NOT_APPLICABLE)

    def test_the_patch_never_fails_a_migrate(self):
        with patch.object(migration, "migrate", autospec=True, side_effect=RuntimeError("boom")):
            migrate_ar_packs_to_marketplace.execute()

        self.assertEqual(migration.state(), migration.PENDING)


class TestMarketplaceMigrationThrottle(ClearsMigrationCaches, MarketplaceInstallCase):
    def setUp(self):
        super().setUp()
        # The upgrade patch sets pending before its first attempt.
        frappe.db.set_default(migration.MIGRATION_KEY, migration.PENDING)
        self.clear_caches()
        self.addCleanup(self.clear_caches)

    def test_run_pending_if_due_throttles(self):
        with patch.object(frappe, "enqueue", autospec=True) as enqueue:
            migration.run_pending_if_due()
            migration.run_pending_if_due()

        enqueue.assert_called_once()
        self.assertEqual(enqueue.call_args.args[0], "frappe_assistant_core.marketplace.migration.run_pending")
        self.assertEqual(enqueue.call_args.kwargs["job_id"], migration.MIGRATION_KEY)
        self.assertTrue(enqueue.call_args.kwargs["deduplicate"])

    def test_a_settled_state_never_queues_work(self):
        for settled in (migration.DONE, migration.NOT_APPLICABLE):
            # migrate() writes these once it has finished.
            frappe.db.set_default(migration.MIGRATION_KEY, settled)
            with patch.object(frappe, "enqueue", autospec=True) as enqueue:
                migration.run_pending_if_due()
            enqueue.assert_not_called()

    def test_run_pending_migrates_and_commits(self):
        # frappe.db.commit would end the test's transaction, so the call is only counted.
        with patch.object(
            migration, "migrate", autospec=True, return_value=migration.DONE
        ) as run, patch.object(frappe.db, "commit", autospec=True) as commit:
            migration.run_pending()

        run.assert_called_once_with()
        commit.assert_called_once_with()

    def test_a_second_run_while_one_is_running_does_nothing(self):
        # Production holds this lock from the first run_pending's start until it has committed.
        self.assertTrue(migration._acquire(migration.LOCK_KEY, 60))
        with patch.object(migration, "migrate", autospec=True) as run:
            migration.run_pending()

        run.assert_not_called()

    def test_the_lock_is_released_when_a_run_fails(self):
        with patch.object(migration, "migrate", autospec=True, side_effect=RuntimeError("boom")):
            with self.assertRaises(RuntimeError):
                migration.run_pending()

        self.assertTrue(migration._acquire(migration.LOCK_KEY, 60))

    def test_run_pending_leaves_a_settled_site_alone(self):
        # migrate() writes this once it has finished.
        frappe.db.set_default(migration.MIGRATION_KEY, migration.DONE)
        with patch.object(migration, "migrate", autospec=True) as run:
            migration.run_pending()

        run.assert_not_called()

    def test_send_message_survives_migration_error(self):
        with patch.object(
            migration, "run_pending_if_due", autospec=True, side_effect=RuntimeError("boom")
        ), patch.object(messages, "start_turn", autospec=True), patch.object(
            messages, "conversation_row", autospec=True, return_value=None
        ):
            result = messages.send_message("tq3c-session", "hello")

        self.assertEqual(result["status"], "processing")

    def test_initialize_spa_survives_migration_error(self):
        with patch.object(
            migration, "run_pending_if_due", autospec=True, side_effect=RuntimeError("boom")
        ), patch.object(
            chat_init, "_build_access", autospec=True, return_value={"can_use": False}
        ), patch.object(chat_init, "_build_quota", autospec=True, return_value={}):
            result = chat_init.initialize_spa()

        self.assertFalse(result["access"]["can_use"])
