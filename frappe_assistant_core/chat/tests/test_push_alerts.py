# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
#
# This program is free software: you can redistribute it and/or modify
# it under the terms of the GNU Affero General Public License as published by
# the Free Software Foundation, either version 3 of the License, or
# (at your option) any later version.
#
# This program is distributed in the hope that it will be useful,
# but WITHOUT ANY WARRANTY; without even the implied warranty of
# MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
# GNU Affero General Public License for more details.
#
# You should have received a copy of the GNU Affero General Public License
# along with this program.  If not, see <https://www.gnu.org/licenses/>.

"""Push notifications: who gets one, when, what it says, and which endpoints are trusted."""

import json
import time
from unittest.mock import patch

import frappe
import pywebpush
from frappe.utils.password import get_decrypted_password

from frappe_assistant_core.chat import push_alerts
from frappe_assistant_core.chat.api import push as push_api
from frappe_assistant_core.chat.api.chat import helpers
from frappe_assistant_core.tests.base_test import BaseAssistantTest

FCM = "https://fcm.googleapis.com/fcm/send/abc123"
# A real P-256 point and auth secret length, as browsers send them.
P256DH = "B" + "A" * 86
AUTH = "a" * 22


def subscription(endpoint=FCM):
    return {"endpoint": endpoint, "keys": {"p256dh": P256DH, "auth": AUTH}}


class TestPushAlerts(BaseAssistantTest):
    def setUp(self):
        super().setUp()
        self.user = "Administrator"
        self.other = self._make_user("push-other@example.com")
        # Seats live in AR, which tests cannot reach; a seated member is the normal case.
        seat = patch.object(push_alerts, "has_seat", autospec=True, return_value=True)
        self.seat = seat.start()
        self.addCleanup(seat.stop)
        # An admin switches chat on with toggle_chat; a fresh install (CI) has it off.
        chat_on = patch.object(push_api, "is_chat_enabled", autospec=True, return_value=True)
        self.chat_on = chat_on.start()
        self.addCleanup(chat_on.stop)
        # The rollback is per class, so every test gets its own conversation and no devices.
        self.session_id = f"push-test-{frappe.generate_hash(length=10)}"
        for user in (self.user, self.other):
            for name in self._devices(user):
                frappe.delete_doc(push_alerts.SUBSCRIPTION_DOCTYPE, name, ignore_permissions=True, force=True)
        # Production creates this row when a chat starts (FAC Chat Conversation, named by session id).
        frappe.get_doc(
            {
                "doctype": "FAC Chat Conversation",
                "session_id": self.session_id,
                "user": self.user,
                "title": "Overdue invoices for Acme",
            }
        ).insert(ignore_permissions=True)

    def tearDown(self):
        # Presence lives in Redis, which the test rollback does not touch.
        for user in (self.user, self.other):
            frappe.cache.delete_value(push_alerts._presence_key(user))
        super().tearDown()

    def _make_user(self, email):
        if not frappe.db.exists("User", email):
            frappe.get_doc(
                {"doctype": "User", "email": email, "first_name": "Push", "send_welcome_email": 0}
            ).insert(ignore_permissions=True)
        return email

    def _devices(self, user):
        return frappe.get_all(push_alerts.SUBSCRIPTION_DOCTYPE, filters={"user": user}, pluck="name")

    # --- which events notify -----------------------------------------------------

    def test_a_turn_paused_for_approval_notifies(self):
        self.assertEqual(
            push_alerts.alert_kind({"event": "stream_complete", "interrupted": True}), push_alerts.APPROVAL
        )

    def test_a_failed_turn_notifies(self):
        self.assertEqual(push_alerts.alert_kind({"event": "stream_error"}), push_alerts.FAILED)

    def test_a_finished_reply_or_a_stop_does_not_notify(self):
        for event in ({"event": "stream_complete"}, {"event": "stream_aborted"}, {"event": "text_delta"}):
            self.assertIsNone(push_alerts.alert_kind(event))

    # --- trusted endpoints -------------------------------------------------------

    def test_accepts_the_browsers_push_services(self):
        for endpoint in (
            FCM,
            "https://jmt17.google.com/fcm/send/x",
            "https://updates.push.services.mozilla.com/wpush/v2/x",
            "https://web.push.apple.com/QGuQ",
            "https://wns2-db5p.notify.windows.com/w/?token=x",
        ):
            self.assertTrue(push_alerts.is_push_service(endpoint), endpoint)

    def test_refuses_endpoints_that_would_aim_the_server_elsewhere(self):
        for endpoint in (
            "http://fcm.googleapis.com/fcm/send/x",
            "https://169.254.169.254/latest/meta-data",
            "https://localhost:8000/api/method/x",
            "https://fcm.googleapis.com.evil.test/x",
            "https://evilpush.apple.com/x",
            "https://user:pw@fcm.googleapis.com/x",
            "not a url",
        ):
            self.assertFalse(push_alerts.is_push_service(endpoint), endpoint)

    def test_subscribing_an_untrusted_endpoint_is_refused(self):
        with self.assertRaises(frappe.ValidationError):
            push_alerts.save_subscription(self.user, subscription("https://internal.example/hook"))
        self.assertEqual(self._devices(self.user), [])

    def test_subscribing_without_keys_is_refused(self):
        with self.assertRaises(frappe.ValidationError):
            push_alerts.save_subscription(self.user, {"endpoint": FCM, "keys": {}})

    # --- devices -----------------------------------------------------------------

    def test_a_device_subscribes_once(self):
        push_alerts.save_subscription(self.user, subscription(), "Android · Chrome")
        push_alerts.save_subscription(self.user, subscription(), "Android · Chrome")
        self.assertEqual(len(self._devices(self.user)), 1)

    def test_a_shared_device_follows_the_person_signed_in(self):
        push_alerts.save_subscription(self.other, subscription())
        push_alerts.save_subscription(self.user, subscription())
        self.assertEqual(self._devices(self.other), [])
        self.assertEqual(len(self._devices(self.user)), 1)

    def test_two_requests_storing_the_same_device_leave_one_row(self):
        push_alerts.save_subscription(self.other, subscription())
        real_update = push_alerts._update_device
        calls = []

        # The race as production meets it: this request looked before the other one's row landed.
        def looked_too_early(digest, values):
            calls.append(digest)
            return False if len(calls) == 1 else real_update(digest, values)

        with patch.object(push_alerts, "_update_device", autospec=True, side_effect=looked_too_early):
            push_alerts.save_subscription(self.user, subscription(), "Android · Chrome")
        self.assertEqual(self._devices(self.other), [])
        self.assertEqual(len(self._devices(self.user)), 1)

    def test_a_user_keeps_at_most_ten_devices(self):
        for i in range(push_alerts.MAX_DEVICES_PER_USER + 2):
            push_alerts.save_subscription(self.user, subscription(f"{FCM}-{i}"))
        self.assertEqual(len(self._devices(self.user)), push_alerts.MAX_DEVICES_PER_USER)

    def test_a_user_can_only_remove_their_own_device(self):
        push_alerts.save_subscription(self.other, subscription())
        push_alerts.remove_subscription(self.user, FCM)
        self.assertEqual(len(self._devices(self.other)), 1)
        push_alerts.remove_subscription(self.other, FCM)
        self.assertEqual(self._devices(self.other), [])

    # --- presence ----------------------------------------------------------------

    def test_a_screen_on_view_holds_notifications_back(self):
        push_alerts.mark_on_screen(self.user, "tab-1", True)
        self.assertTrue(push_alerts.is_on_screen(self.user))
        push_alerts.mark_on_screen(self.user, "tab-1", False)
        self.assertFalse(push_alerts.is_on_screen(self.user))

    def test_one_tab_hiding_does_not_hide_another_on_view(self):
        push_alerts.mark_on_screen(self.user, "phone", True)
        push_alerts.mark_on_screen(self.user, "laptop", True)
        push_alerts.mark_on_screen(self.user, "laptop", False)
        self.assertTrue(push_alerts.is_on_screen(self.user))

    def test_a_screen_that_stopped_reporting_counts_as_gone(self):
        push_alerts.mark_on_screen(self.user, "tab-1", True)
        later = time.time() + push_alerts.ON_SCREEN_SECONDS + 1
        with patch.object(push_alerts.time, "time", return_value=later):
            self.assertFalse(push_alerts.is_on_screen(self.user))

    # --- the relay hook ----------------------------------------------------------

    def _relay(self, data):
        with patch.object(frappe, "enqueue", autospec=True) as enqueue, patch.object(
            frappe, "publish_realtime", autospec=True
        ):
            # The real path: every relay event goes through _emit_socket_event.
            helpers._emit_socket_event(self.session_id, data)
        return enqueue

    def test_an_approval_while_away_queues_a_push_with_the_chat_title(self):
        push_alerts.save_subscription(self.user, subscription())
        enqueue = self._relay({"event": "stream_complete", "interrupted": True, "message_id": "m1"})
        enqueue.assert_called_once()
        kwargs = enqueue.call_args.kwargs
        self.assertEqual(kwargs["user"], self.user)
        self.assertEqual(kwargs["kind"], push_alerts.APPROVAL)
        self.assertEqual(kwargs["chat_title"], "Overdue invoices for Acme")

    def test_nothing_is_pushed_while_the_user_is_on_screen(self):
        push_alerts.save_subscription(self.user, subscription())
        push_alerts.mark_on_screen(self.user, "tab-1", True)
        self._relay({"event": "stream_error"}).assert_not_called()

    def test_nothing_is_pushed_to_a_user_without_devices(self):
        self._relay({"event": "stream_error"}).assert_not_called()

    def test_a_finished_reply_queues_nothing(self):
        push_alerts.save_subscription(self.user, subscription())
        self._relay({"event": "stream_complete"}).assert_not_called()

    # --- keys --------------------------------------------------------------------

    def test_the_site_keeps_one_key_pair_and_encrypts_the_private_half(self):
        first = push_alerts.public_key()
        self.assertEqual(push_alerts.public_key(), first)
        stored = frappe.db.get_single_value(push_alerts.SETTINGS_DOCTYPE, "push_vapid_private_key")
        self.assertNotIn("PRIVATE KEY", stored or "")
        private = get_decrypted_password(
            push_alerts.SETTINGS_DOCTYPE, push_alerts.SETTINGS_DOCTYPE, "push_vapid_private_key"
        )
        self.assertTrue(private.startswith("-----BEGIN PRIVATE KEY-----"))

    # --- delivery ----------------------------------------------------------------

    def test_the_lock_screen_shows_the_chat_title_only(self):
        payload = push_alerts.notification_payload(push_alerts.APPROVAL, self.session_id, "Overdue invoices")
        self.assertEqual(payload["body"], "Overdue invoices")
        self.assertEqual(payload["url"], f"/copilot/chat/{self.session_id}")
        self.assertEqual(set(payload), {"kind", "title", "body", "tag", "url"})

    def test_delivery_sends_to_every_device_with_a_short_lived_failure(self):
        push_alerts.save_subscription(self.user, subscription())
        with patch.object(pywebpush, "webpush", autospec=True) as webpush:
            push_alerts.deliver(self.user, push_alerts.FAILED, self.session_id, "Overdue invoices")
        webpush.assert_called_once()
        kwargs = webpush.call_args.kwargs
        self.assertEqual(kwargs["subscription_info"]["endpoint"], FCM)
        self.assertEqual(kwargs["ttl"], push_alerts.TTL_SECONDS[push_alerts.FAILED])
        self.assertEqual(json.loads(kwargs["data"])["body"], "Overdue invoices")
        self.assertLessEqual(len(kwargs["headers"]["Topic"]), 32)

    def test_a_disabled_user_is_sent_nothing(self):
        push_alerts.save_subscription(self.other, subscription())
        # An admin disables the user; their devices stay saved until they sign out in the app.
        frappe.db.set_value("User", self.other, "enabled", 0)
        self.addCleanup(frappe.db.set_value, "User", self.other, "enabled", 1)
        with patch.object(pywebpush, "webpush", autospec=True) as webpush:
            push_alerts.deliver(self.other, push_alerts.APPROVAL, self.session_id, "Overdue invoices")
        webpush.assert_not_called()

    def test_a_user_who_lost_their_seat_is_sent_nothing(self):
        push_alerts.save_subscription(self.user, subscription())
        # Settings > Users removes the member; AR then reports no Active seat.
        self.seat.return_value = False
        with patch.object(pywebpush, "webpush", autospec=True) as webpush:
            push_alerts.deliver(self.user, push_alerts.APPROVAL, self.session_id, "Overdue invoices")
        webpush.assert_not_called()

    def test_a_device_the_push_service_has_dropped_is_forgotten(self):
        push_alerts.save_subscription(self.user, subscription())
        gone = pywebpush.WebPushException("Push failed: 410 Gone", response=frappe._dict(status_code=410))
        with patch.object(pywebpush, "webpush", autospec=True, side_effect=gone):
            push_alerts.deliver(self.user, push_alerts.APPROVAL, self.session_id, "")
        self.assertEqual(self._devices(self.user), [])

    # --- endpoints ---------------------------------------------------------------

    def test_presence_rejects_an_oversized_client_id(self):
        with self.assertRaises(frappe.ValidationError):
            push_api.set_presence("x" * 200, True)

    def test_subscribing_needs_a_seat(self):
        with patch.object(push_api, "has_seat", autospec=True, return_value=False):
            with self.assertRaises(frappe.PermissionError):
                push_api.subscribe(subscription())
        self.assertEqual(self._devices(self.user), [])

        with patch.object(push_api, "has_seat", autospec=True, return_value=True):
            push_api.subscribe(subscription())
        self.assertEqual(len(self._devices(self.user)), 1)

    def test_the_endpoints_refuse_while_chat_is_off(self):
        self.chat_on.return_value = False
        # Seated, so only chat being off can refuse.
        with patch.object(push_api, "has_seat", autospec=True, return_value=True):
            with self.assertRaises(frappe.PermissionError):
                push_api.subscribe(subscription())
        self.assertEqual(self._devices(self.user), [])
