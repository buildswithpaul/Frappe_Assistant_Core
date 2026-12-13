# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""Per-day use counting: buffered in Redis, flushed to one row per key, Guest skipped, failures
swallowed, 30-day retention."""

from unittest.mock import patch

import frappe
import redis
from frappe.utils import add_days, nowdate

from frappe_assistant_core.marketplace import usage
from frappe_assistant_core.marketplace.usage import (
    flush_usage_counts,
    purge_old_usage_counts,
    record_use,
    surface_of,
)
from frappe_assistant_core.tests.base_test import BaseAssistantTest, discard_buffered_usage_counts

DOCTYPE = "FAC Usage Count"
OTHER_USER = "usage-other@example.com"


def _rows(**filters):
    flush_usage_counts()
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
        discard_buffered_usage_counts()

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

    def test_redis_failure_is_swallowed(self):
        with patch.object(
            type(frappe.cache), "hincrby", autospec=True, side_effect=redis.exceptions.ConnectionError
        ):
            record_use("page_open", "FAC Page", "p3", user="Administrator")

        self.assertEqual(_rows(), [])

    def test_unknown_kind_and_turn_surface_not_counted(self):
        record_use("page_view", "FAC Page", "p4", user="Administrator")
        record_use("turn", None, "chat", user="Administrator")

        self.assertEqual(_rows(), [])

    def test_record_use_writes_nothing_to_the_database(self):
        record_use("page_open", "FAC Page", "p5", user="Administrator")

        self.assertEqual(frappe.get_all(DOCTYPE), [])
        self.assertEqual([r.count for r in _rows(item_name="p5")], [1])

    def test_flushes_add_to_the_stored_count(self):
        record_use("page_open", "FAC Page", "p6", user="Administrator")
        flush_usage_counts()
        record_use("page_open", "FAC Page", "p6", user="Administrator")
        record_use("page_open", "FAC Page", "p6", user="Administrator")
        flush_usage_counts()

        self.assertEqual([r.count for r in _rows(item_name="p6")], [3])

    def test_flush_with_nothing_buffered_changes_nothing(self):
        record_use("page_open", "FAC Page", "p7", user="Administrator")
        flush_usage_counts()
        before = frappe.get_all(DOCTYPE, fields=["name", "count", "modified"])

        flush_usage_counts()

        self.assertEqual(frappe.get_all(DOCTYPE, fields=["name", "count", "modified"]), before)

    def test_use_counted_while_a_flush_runs_is_kept(self):
        write_count = usage._write_count

        def write_while_a_page_opens(*args):
            # a request on another worker counts a use after the flush took the buffer
            record_use("page_open", "FAC Page", "p8", user="Administrator")
            write_count(*args)

        record_use("page_open", "FAC Page", "p8", user="Administrator")
        with patch.object(usage, "_write_count", autospec=True, side_effect=write_while_a_page_opens):
            flush_usage_counts()

        self.assertEqual([r.count for r in _rows(item_name="p8")], [2])

    def test_failed_flush_keeps_the_counts_buffered(self):
        record_use("page_open", "FAC Page", "p9", user="Administrator")
        record_use("skill_read", "FAC Skill", "s9", user="Administrator")
        write_count = usage._write_count
        calls = []

        def fail_on_second_write(*args):
            calls.append(args)
            if len(calls) == 2:
                raise frappe.QueryDeadlockError
            write_count(*args)

        with patch.object(usage, "_write_count", autospec=True, side_effect=fail_on_second_write):
            flush_usage_counts()
        self.assertEqual(frappe.get_all(DOCTYPE), [])

        self.assertEqual(sorted(r.count for r in _rows()), [1, 1])

    def test_buffer_survives_clear_cache(self):
        record_use("page_open", "FAC Page", "p10", user="Administrator")

        def text(key):
            return key.decode() if isinstance(key, bytes) else key

        # clear_cache keeps every key that get_keys finds for a persistent_cache_keys entry
        kept = {
            text(key)
            for entry in frappe.get_hooks("persistent_cache_keys")
            for key in frappe.cache.get_keys(entry)
        }
        self.assertIn(text(usage._buffer_key(nowdate())), kept)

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
