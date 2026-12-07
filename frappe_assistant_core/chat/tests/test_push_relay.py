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

"""The poll that collects FAC Cloud's phone notifications and the job that sends each one."""

import json
from unittest.mock import create_autospec, patch

import frappe
import pywebpush
from assistant_runtime_sdk import AssistantRuntimeClient
from frappe.utils import nowdate

from frappe_assistant_core.chat import push_alerts, push_relay
from frappe_assistant_core.tests.base_test import BaseAssistantTest

PREFS = "FAC Chat User Preferences"
SETTINGS = "FAC Chat Settings"
ENQUEUE = "frappe_assistant_core.chat.push_relay.frappe.enqueue"


def subscription(user):
    return {
        "endpoint": f"https://fcm.googleapis.com/fcm/send/{user}",
        "keys": {"p256dh": "B" + "A" * 86, "auth": "a" * 22},
    }


def item(category="news", notification_id="n1", user_ids=()):
    return {
        "id": notification_id,
        "category": category,
        "title": "What's new",
        "body": "Read about it",
        "route": "/whats-new",
        "user_ids": list(user_ids),
    }


class TestPushRelay(BaseAssistantTest):
    def setUp(self):
        super().setUp()
        self.wants_news = self._make_user("relay-news@example.com", news=1)
        self.no_news = self._make_user("relay-nonews@example.com", news=0)
        for user in (self.wants_news, self.no_news):
            frappe.db.delete(push_alerts.SUBSCRIPTION_DOCTYPE, {"user": user})
        frappe.db.delete(push_alerts.SUBSCRIPTION_DOCTYPE, {"user": "Administrator"})
        self.users = (self.wants_news, self.no_news)
        for user in self.users:
            push_alerts.save_subscription(user, subscription(user))
        self._cleanup_cache()
        self.addCleanup(self._cleanup_cache)

        self.client = create_autospec(AssistantRuntimeClient, instance=True)
        self.client.pending_push.return_value = {"notifications": [], "admins": []}
        for target, kwargs in (
            (
                "frappe_assistant_core.chat.fac_cloud_client.get_fac_cloud_client",
                {"return_value": self.client},
            ),
            (f"{push_relay.__name__}.is_chat_enabled", {"return_value": True}),
            (f"{push_alerts.__name__}.has_seat", {"return_value": True}),
        ):
            patcher = patch(target, autospec=True, **kwargs)
            patcher.start()
            self.addCleanup(patcher.stop)
        # Registering the site with FAC Cloud (the Settings > Connect flow) stores this status.
        frappe.db.set_single_value(SETTINGS, "registration_status", "Registered")

    def _make_user(self, email, news):
        if not frappe.db.exists("User", email):
            frappe.get_doc(
                {"doctype": "User", "email": email, "first_name": "Relay", "send_welcome_email": 0}
            ).insert(ignore_permissions=True)
        frappe.db.delete(PREFS, {"user": email})
        # Production writes this row when the user flips a switch (chat.api.push.update_push_topics).
        frappe.get_doc({"doctype": PREFS, "user": email, "push_news": news, "push_billing": 1}).insert(
            ignore_permissions=True
        )
        return email

    def _cleanup_cache(self):
        for key in (push_relay.ADMINS_CACHE_KEY, push_relay.RESULTS_KEY, push_relay.REPORTED_USERS_KEY):
            frappe.cache.delete_value(key)
        for user in (*self.users, "Administrator"):
            frappe.cache.delete_value(f"fac_push_capped:{user}:{nowdate()}")

    def _send(self, notification):
        with patch.object(pywebpush, "webpush", autospec=True) as webpush:
            push_relay.send_cloud_notification(notification)
        return webpush

    def _results(self):
        return [json.loads(raw) for raw in frappe.cache.lrange(push_relay.RESULTS_KEY, 0, -1)]

    def _report(self, call=-1):
        return self.client.pending_push.call_args_list[call].kwargs["report"]

    # --- the poll ----------------------------------------------------------------

    def test_poll_skips_without_devices_or_registration(self):
        frappe.db.delete(push_alerts.SUBSCRIPTION_DOCTYPE)
        push_relay.poll_pending_push()
        self.client.pending_push.assert_not_called()

        push_alerts.save_subscription(self.wants_news, subscription(self.wants_news))
        frappe.db.set_single_value(SETTINGS, "registration_status", "Not Registered")
        push_relay.poll_pending_push()
        self.client.pending_push.assert_not_called()

    def test_poll_skips_when_chat_is_off(self):
        with patch(f"{push_relay.__name__}.is_chat_enabled", return_value=False):
            push_relay.poll_pending_push()
        self.client.pending_push.assert_not_called()

    def test_poll_reports_users_once(self):
        push_relay.poll_pending_push()
        users = self._report()["users"]
        self.assertEqual(users[self.wants_news], {"devices": 1, "billing": True, "news": True})
        self.assertEqual(users[self.no_news], {"devices": 1, "billing": True, "news": False})

        push_relay.poll_pending_push()
        self.assertNotIn("users", self._report() or {})

        push_alerts.save_subscription(self.no_news, subscription("second-" + self.no_news))
        push_relay.poll_pending_push()
        self.assertEqual(self._report()["users"][self.no_news]["devices"], 2)

    def test_user_without_preferences_reports_the_defaults(self):
        frappe.db.delete(PREFS, {"user": self.no_news})
        push_relay.poll_pending_push()
        self.assertEqual(
            self._report()["users"][self.no_news], {"devices": 1, "billing": True, "news": False}
        )

    def test_user_who_lost_every_device_is_reported_with_zero(self):
        push_relay.poll_pending_push()
        frappe.db.delete(push_alerts.SUBSCRIPTION_DOCTYPE, {"user": self.no_news})
        push_relay.poll_pending_push()
        self.assertEqual(
            self._report()["users"][self.no_news], {"devices": 0, "billing": True, "news": False}
        )
        push_relay.poll_pending_push()
        self.assertNotIn("users", self._report() or {})

    def test_failed_poll_does_not_remember_the_users(self):
        self.client.pending_push.side_effect = [
            RuntimeError("AR is down"),
            {"notifications": [], "admins": []},
        ]
        push_relay.poll_pending_push()
        push_relay.poll_pending_push()
        self.assertIn(self.wants_news, self._report()["users"])

    def test_poll_queues_each_notification_and_caches_admins(self):
        first, second = item(notification_id="a"), item("billing", "b")
        self.client.pending_push.return_value = {
            "notifications": [first, second],
            "admins": ["boss@example.com"],
        }
        with patch(ENQUEUE, autospec=True) as enqueue:
            push_relay.poll_pending_push()
        self.assertEqual(enqueue.call_count, 2)
        kwargs = enqueue.call_args_list[0].kwargs
        self.assertEqual(
            (kwargs["queue"], kwargs["job_id"], kwargs["deduplicate"], kwargs["item"]),
            ("short", "fac_cloud_push:a", True, first),
        )
        self.assertEqual(
            enqueue.call_args_list[0].args[0], "frappe_assistant_core.chat.push_relay.send_cloud_notification"
        )
        self.assertTrue(push_relay.is_cloud_admin("boss@example.com"))
        self.assertEqual(
            self.client.pending_push.call_args.kwargs["timeout"], push_relay.POLL_TIMEOUT_SECONDS
        )

    def test_poll_never_raises(self):
        self.client.pending_push.side_effect = RuntimeError("AR is down")
        with patch.object(push_relay.frappe, "log_error", autospec=True) as log_error:
            push_relay.poll_pending_push()
        self.assertEqual(log_error.call_args.kwargs["title"], "FAC Cloud push poll failed")

    def test_results_reported_then_cleared(self):
        self._send(item(user_ids=self.users))
        self.client.pending_push.side_effect = [RuntimeError("down"), {"notifications": [], "admins": []}]
        push_relay.poll_pending_push()
        self.assertEqual(len(self._results()), 1)

        push_relay.poll_pending_push()
        self.assertEqual(self._report()["deliveries"][0]["notification"], "n1")
        self.assertEqual(self._results(), [])

    def test_result_appended_during_a_poll_is_kept(self):
        self._send(item(notification_id="old", user_ids=self.users))

        def concurrent_send(**_kwargs):
            self._send(item(notification_id="new", user_ids=self.users, category="billing"))
            return {"notifications": [], "admins": []}

        self.client.pending_push.side_effect = concurrent_send
        push_relay.poll_pending_push()
        self.assertEqual([r["notification"] for r in self._results()], ["new"])

    # --- sending -----------------------------------------------------------------

    def test_broadcast_respects_switches(self):
        webpush = self._send(item(user_ids=self.users))
        self.assertEqual(webpush.call_count, 1)
        self.assertEqual(
            self._results()[0],
            {
                "notification": "n1",
                "targeted": 2,
                "sent": 1,
                "failed": 0,
                "skipped_switch": 1,
                "skipped_cap": 0,
            },
        )
        payload = json.loads(webpush.call_args.kwargs["data"])
        self.assertEqual(
            payload,
            {
                "kind": "news",
                "title": "What's new",
                "body": "Read about it",
                "tag": "fac-cloud:n1",
                "url": "/copilot/whats-new",
            },
        )
        self.assertEqual(webpush.call_args.kwargs["ttl"], push_alerts.TTL_SECONDS["news"])

    def test_billing_goes_only_to_users_with_the_billing_switch(self):
        frappe.db.set_value(PREFS, self.no_news, "push_billing", 0)
        webpush = self._send(item("billing", "b1", self.users))
        self.assertEqual(webpush.call_count, 1)
        self.assertEqual(
            webpush.call_args.kwargs["subscription_info"]["endpoint"],
            subscription(self.wants_news)["endpoint"],
        )
        self.assertEqual(self._results()[0]["skipped_switch"], 1)

    def test_second_news_same_day_is_capped(self):
        self._send(item(notification_id="n1", user_ids=[self.wants_news]))
        webpush = self._send(item("offers", "n2", [self.wants_news]))
        webpush.assert_not_called()
        self.assertEqual(self._results()[1]["skipped_cap"], 1)
        self.assertEqual(self._results()[1]["sent"], 0)

    def test_billing_not_capped(self):
        self._send(item(notification_id="n1", user_ids=[self.wants_news]))
        webpush = self._send(item("billing", "b1", [self.wants_news]))
        webpush.assert_called_once()
        self.assertEqual(self._results()[1]["skipped_cap"], 0)

    def test_broadcast_skips_unseated_user(self):
        with patch(f"{push_alerts.__name__}.has_seat", return_value=False):
            webpush = self._send(item(user_ids=[self.wants_news]))
        webpush.assert_not_called()
        self.assertEqual(self._results()[0]["targeted"], 0)

    def test_broadcast_ignores_on_screen_presence(self):
        push_alerts.mark_on_screen(self.wants_news, "tab", True)
        self.addCleanup(frappe.cache.delete_value, push_alerts._presence_key(self.wants_news))
        webpush = self._send(item(user_ids=[self.wants_news]))
        webpush.assert_called_once()

    def test_user_without_a_device_is_not_targeted(self):
        frappe.db.delete(push_alerts.SUBSCRIPTION_DOCTYPE, {"user": self.wants_news})
        webpush = self._send(item(user_ids=[self.wants_news]))
        webpush.assert_not_called()
        self.assertEqual(self._results()[0]["targeted"], 0)

    def test_deliver_unchanged_for_approval(self):
        # Production reaches deliver through on_relay_event, which enqueues it for an interrupted turn.
        with patch.object(pywebpush, "webpush", autospec=True) as webpush:
            push_alerts.deliver(self.wants_news, push_alerts.APPROVAL, "session-1", "Overdue invoices")
        webpush.assert_called_once()
        self.assertEqual(webpush.call_args.kwargs["headers"]["Urgency"], "high")
        self.assertEqual(webpush.call_args.kwargs["ttl"], push_alerts.TTL_SECONDS[push_alerts.APPROVAL])
