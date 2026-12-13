# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""Per-day use counting: one row per key, Guest skipped, failures swallowed, 30-day retention."""

from unittest.mock import patch

import frappe
from frappe.utils import add_days, nowdate

from frappe_assistant_core.marketplace import usage
from frappe_assistant_core.marketplace.usage import purge_old_usage_counts, record_use, surface_of
from frappe_assistant_core.tests.base_test import BaseAssistantTest

DOCTYPE = "FAC Usage Count"
OTHER_USER = "usage-other@example.com"


def _rows(**filters):
    return frappe.get_all(DOCTYPE, filters=filters, fields=["name", "day", "user", "count"])


def _insert_row(day: str, key: str) -> None:
    frappe.get_doc(
        {
            "doctype": DOCTYPE,
            "day": day,
            "kind": "page_open",
            "item_doctype": "FAC Page",
            "item_name": key,
            "user": "Administrator",
            "count": 1,
        }
    ).insert(ignore_permissions=True)


class TestUsageCount(BaseAssistantTest):
    @classmethod
    def setUpClass(cls):
        # creating the table is DDL, which commits: it must run before the class transaction opens
        frappe.reload_doc("assistant_core", "doctype", "fac_usage_count")
        super().setUpClass()

    def setUp(self):
        super().setUp()
        frappe.db.delete(DOCTYPE)

    def test_same_key_increments_one_row(self):
        record_use("page_open", "FAC Page", "p1", user="Administrator")
        record_use("page_open", "FAC Page", "p1", user="Administrator")

        rows = _rows(item_name="p1")
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0].count, 2)

    def test_users_and_days_are_separate_rows(self):
        # production reaches a row for yesterday by a use on the previous day
        _insert_row(add_days(nowdate(), -1), "p2")

        record_use("page_open", "FAC Page", "p2", user="Administrator")
        record_use("page_open", "FAC Page", "p2", user=OTHER_USER)

        today = _rows(item_name="p2", day=nowdate())
        self.assertEqual({r.user for r in today}, {"Administrator", OTHER_USER})
        yesterday = _rows(item_name="p2", day=add_days(nowdate(), -1))
        self.assertEqual([r.count for r in yesterday], [1])

    def test_guest_not_counted(self):
        record_use("turn", None, "chat", user="Guest")

        self.assertEqual(_rows(), [])

    def test_failure_is_swallowed(self):
        with patch.object(usage, "_write_count", autospec=True, side_effect=Exception("db down")):
            record_use("page_open", "FAC Page", "p3", user="Administrator")

        self.assertEqual(_rows(), [])

    def test_surface_of(self):
        iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148"
        self.assertEqual(surface_of("mobile", None), "mobile_app")
        self.assertEqual(surface_of("widget", None), "widget")
        self.assertEqual(surface_of("raven", None), "raven")
        self.assertEqual(surface_of("spa", iphone), "phone_browser")
        self.assertEqual(surface_of("spa", "Mozilla/5.0 (Linux; Android 14)"), "phone_browser")
        self.assertEqual(surface_of("spa", "Mozilla/5.0 (Macintosh)"), "desktop_browser")
        self.assertEqual(surface_of("spa", None), "desktop_browser")
        self.assertEqual(surface_of("bogus", None), "api")

    def test_purge_keeps_30_days(self):
        # production reaches rows this old by uses on those days, left after the job last ran
        _insert_row(add_days(nowdate(), -31), "old")
        _insert_row(add_days(nowdate(), -30), "edge")

        purge_old_usage_counts()

        self.assertEqual([r.day for r in _rows(item_name="old")], [])
        self.assertEqual(len(_rows(item_name="edge")), 1)
