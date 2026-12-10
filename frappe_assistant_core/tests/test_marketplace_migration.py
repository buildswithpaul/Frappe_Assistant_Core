# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""FAC Cloud tenants get the AR packs they had enabled from the official marketplace repo."""

from unittest.mock import create_autospec, patch

import frappe
from assistant_runtime_sdk.client import AssistantRuntimeClient

from frappe_assistant_core.chat.api import init as chat_init
from frappe_assistant_core.chat.api.chat import messages
from frappe_assistant_core.marketplace import migration
from frappe_assistant_core.marketplace.install import uninstall_pack
from frappe_assistant_core.marketplace.seed import ensure_official_repo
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


class TestMarketplaceMigration(MarketplaceInstallCase):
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


class TestMarketplaceMigrationThrottle(MarketplaceInstallCase):
    def setUp(self):
        super().setUp()
        # The upgrade patch sets pending before its first attempt.
        frappe.db.set_default(migration.MIGRATION_KEY, migration.PENDING)
        frappe.cache.delete_value(migration.THROTTLE_KEY)
        self.addCleanup(frappe.cache.delete_value, migration.THROTTLE_KEY)

    def test_run_pending_if_due_throttles(self):
        with patch.object(frappe, "enqueue", autospec=True) as enqueue:
            migration.run_pending_if_due()
            migration.run_pending_if_due()

        enqueue.assert_called_once()
        self.assertEqual(enqueue.call_args.args[0], "frappe_assistant_core.marketplace.migration.run_pending")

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

    def test_run_pending_leaves_a_settled_site_alone(self):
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
