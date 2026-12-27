# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""A rotated tenant secret reaches the site even when the browser that asked for it is gone.

Confirming a rebind by email changes the secret on FAC Cloud, which holds the new one for a short
while and hands it out once. Only the wizard's polling used to collect it, so closing the tab before
it did left every signed call refused.
"""

from unittest.mock import create_autospec, patch

import frappe
from assistant_runtime_sdk.client import AssistantRuntimeClient
from frappe.utils import add_to_date, now_datetime

from frappe_assistant_core.chat.api.settings.registration import (
    complete_email_verification,
    poll_for_rotated_secret,
    register_with_ar,
    request_site_rebind,
    reset_registration,
)
from frappe_assistant_core.chat.tenant_credentials import read_tenant_secret, store_tenant_secret
from frappe_assistant_core.tests.base_test import BaseAssistantTest

SETTINGS = "FAC Chat Settings"
OLD_SECRET = "o" * 64
NEW_SECRET = "n" * 64
SITE_URL = "https://site.example.com"
NOT_CONFIRMED = {"error": "Token already used or expired"}
CONFIRMED = {"tenant_secret": NEW_SECRET}
REGISTRATION = "frappe_assistant_core.chat.api.settings.registration"


def run_scheduled_pickup() -> None:
    """Run the pickup job as the scheduler would find it in hooks."""
    paths = [
        path
        for jobs in frappe.get_hooks("scheduler_events").get("cron", {}).values()
        for path in jobs
        if path.endswith(".collect_pending_rebind_secret")
    ]
    assert len(paths) == 1, "the pickup must be scheduled exactly once"
    frappe.get_attr(paths[0])()


class TestRebindSecretPickup(BaseAssistantTest):
    @classmethod
    def setUpClass(cls):
        # Registered first, so it runs after the rollback: no cached copy of the test tenant stays.
        cls.addClassCleanup(frappe.clear_document_cache, SETTINGS, SETTINGS)
        super().setUpClass()

    def setUp(self):
        super().setUp()
        # A registered site, as registration leaves it: tenant id, status and a stored secret.
        settings = frappe.get_single(SETTINGS)
        settings.tenant_id = "tenant-under-test"
        settings.registration_status = "Registered"
        settings.pending_rebind_token = None
        settings.save(ignore_permissions=True)
        store_tenant_secret(OLD_SECRET)

        self.ar = create_autospec(AssistantRuntimeClient, instance=True)
        self.ar.request_rebind.return_value = {"rebind_token": "rebind-1", "expires_at": "soon"}
        self._patch("frappe_assistant_core.chat.fac_cloud_client.get_fac_cloud_client").return_value = self.ar
        self.pickup = self._patch("assistant_runtime_sdk.client.get_rotated_secret", autospec=True)
        self.pickup.return_value = NOT_CONFIRMED

    def _patch(self, target: str, **kwargs):
        patcher = patch(target, **kwargs)
        self.addCleanup(patcher.stop)
        return patcher.start()

    def _pending(self) -> str | None:
        return frappe.db.get_single_value(SETTINGS, "pending_rebind_token") or None

    def test_a_confirmed_secret_is_collected_with_no_browser_open(self):
        request_site_rebind(SITE_URL)
        self.pickup.return_value = CONFIRMED

        run_scheduled_pickup()

        self.assertEqual(read_tenant_secret(), NEW_SECRET)
        self.assertIsNone(self._pending())

    def test_an_unconfirmed_rebind_stays_pending(self):
        request_site_rebind(SITE_URL)

        run_scheduled_pickup()

        self.assertEqual(self._pending(), "rebind-1")
        self.assertEqual(read_tenant_secret(), OLD_SECRET)

    def test_a_lapsed_rebind_is_forgotten(self):
        request_site_rebind(SITE_URL)
        later = add_to_date(now_datetime(), minutes=46)

        with patch(f"{REGISTRATION}.now_datetime", return_value=later):
            run_scheduled_pickup()

        self.assertIsNone(self._pending())

    def test_a_token_left_by_an_older_release_is_forgotten_on_the_first_run(self):
        # Releases before this one kept no request time, and never cleared a token that lapsed.
        frappe.db.set_single_value(SETTINGS, "pending_rebind_token", "stale-rebind")

        run_scheduled_pickup()

        self.assertIsNone(self._pending())

    def test_registering_again_drops_the_pending_rebind(self):
        request_site_rebind(SITE_URL)
        # The signed-in user resolves to a real address, as on any site that can register.
        self._patch("frappe_assistant_core.chat.api.auth._ar_user_id").return_value = "owner@example.com"
        register = self._patch("frappe_assistant_core.chat.fac_cloud_client.register_tenant", autospec=True)
        register.return_value = {"tenant_id": "tenant-under-test", "tenant_secret": "r" * 64}
        self._patch("frappe_assistant_core.chat.quota_cache.update_from_ar", autospec=True)
        self._patch(f"{REGISTRATION}._report_site_to_ar", autospec=True)

        self.assertTrue(register_with_ar(owner_email="owner@example.com", terms_version="v1")["success"])

        self.assertIsNone(self._pending())
        self.pickup.return_value = CONFIRMED
        run_scheduled_pickup()
        self.assertEqual(read_tenant_secret(), "r" * 64)

    def test_nothing_is_asked_when_no_rebind_is_pending(self):
        run_scheduled_pickup()

        self.pickup.assert_not_called()

    def test_the_open_wizard_hears_of_a_secret_the_job_collected_first(self):
        request_site_rebind(SITE_URL)
        self.pickup.return_value = CONFIRMED
        run_scheduled_pickup()

        self.assertEqual(poll_for_rotated_secret(), {"success": True})

    def test_starting_again_collects_the_waiting_secret_before_signing(self):
        request_site_rebind(SITE_URL)
        self.pickup.return_value = CONFIRMED
        signed_with = []

        def request_rebind(new_site_url):
            signed_with.append(read_tenant_secret())
            return {"rebind_token": "rebind-2", "expires_at": "soon"}

        self.ar.request_rebind.side_effect = request_rebind

        request_site_rebind(SITE_URL)

        self.assertEqual(signed_with, [NEW_SECRET])
        self.assertEqual(self._pending(), "rebind-2")

    def test_reset_registration_drops_the_pending_rebind(self):
        request_site_rebind(SITE_URL)
        reset_registration()
        self.assertIsNone(self._pending())
        self.pickup.return_value = CONFIRMED

        run_scheduled_pickup()

        self.pickup.assert_not_called()
        self.assertIsNone(read_tenant_secret(raise_exception=False))

    def test_success_is_not_reported_once_the_rebind_is_old(self):
        request_site_rebind(SITE_URL)
        self.pickup.return_value = CONFIRMED
        run_scheduled_pickup()
        later = add_to_date(now_datetime(), minutes=46)

        with patch(f"{REGISTRATION}.now_datetime", return_value=later):
            self.assertFalse(poll_for_rotated_secret()["success"])

    def test_a_rebind_is_dropped_once_the_site_is_no_longer_registered(self):
        request_site_rebind(SITE_URL)
        # The waitlist, pending-email and unreadable-secret paths all leave the site unregistered.
        frappe.db.set_single_value(SETTINGS, "registration_status", "Not Registered")
        self.pickup.return_value = CONFIRMED

        run_scheduled_pickup()

        self.pickup.assert_not_called()
        self.assertIsNone(self._pending())
        self.assertEqual(read_tenant_secret(), OLD_SECRET)

    def test_a_new_registration_is_not_overwritten_by_an_older_rebind(self):
        request_site_rebind(SITE_URL)
        verified = self._patch("requests.post", autospec=True)
        verified.return_value.json.return_value = {"message": {"verified": True, "tenant_id": "tenant-2"}}
        self._patch("assistant_runtime_sdk.client.get_initial_secret", autospec=True).return_value = {
            "tenant_secret": "i" * 64
        }
        self._patch(f"{REGISTRATION}._report_site_to_ar", autospec=True)
        complete_email_verification("verification-token")
        self.pickup.return_value = CONFIRMED

        run_scheduled_pickup()

        self.assertEqual(read_tenant_secret(), "i" * 64)

    def test_a_collected_secret_survives_a_failed_new_request(self):
        request_site_rebind(SITE_URL)
        self.pickup.return_value = CONFIRMED
        self.ar.request_rebind.side_effect = ValueError("unreadable answer")

        result = request_site_rebind(SITE_URL)

        # Raising here would roll the request back and lose a secret FAC Cloud will not resend.
        self.assertFalse(result["success"])
        self.assertEqual(read_tenant_secret(), NEW_SECRET)
