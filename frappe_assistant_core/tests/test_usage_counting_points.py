# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""Use is counted where a skill, prompt template, FAC Page or chat turn is served, and only then."""

from unittest.mock import patch

import frappe
import redis
from frappe.utils import set_request

from frappe_assistant_core.api.fac_page import get_page
from frappe_assistant_core.api.handlers.prompts import handle_prompts_get
from frappe_assistant_core.api.handlers.resources import handle_resources_read
from frappe_assistant_core.chat.api.chat import messages
from frappe_assistant_core.chat.api.privacy import _set_processing_restricted_flag
from frappe_assistant_core.marketplace import usage
from frappe_assistant_core.mcp.skills import SKILL_URI, handle_skills_get, read_resource
from frappe_assistant_core.tests.base_test import BaseAssistantTest, discard_buffered_usage_counts
from frappe_assistant_core.tests.test_fac_page import _insert_shared_page
from frappe_assistant_core.tests.test_marketplace_install import MarketplaceInstallCase

DOCTYPE = "FAC Usage Count"
ANDROID_UA = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Mobile Safari/537.36"


def _counts(kind: str, item_name: str | None = None) -> list:
    usage.flush_usage_counts()
    filters = {"kind": kind}
    if item_name is not None:
        filters["item_name"] = item_name
    return frappe.get_all(DOCTYPE, filters=filters, fields=["item_doctype", "item_name", "user", "count"])


def _create_usage_table() -> None:
    # creating the table is DDL, which commits: it must run before the class transaction opens
    frappe.reload_doc("assistant_core", "doctype", "fac_usage_count")


class TestMarketplaceUseCounting(MarketplaceInstallCase):
    @classmethod
    def setUpClass(cls):
        _create_usage_table()
        super().setUpClass()

    def setUp(self):
        super().setUp()
        frappe.db.delete(DOCTYPE)
        discard_buffered_usage_counts()
        self.install(roles=["System Manager"])

    def _read_skill(self, era: str, uri: str) -> dict:
        frappe.local.mcp_era = era
        return read_resource({"uri": uri}, handle_resources_read)

    def test_skill_read_counted_once_per_read(self):
        uri = SKILL_URI.format(skill_id=self.skill_id)
        self._read_skill("modern", uri)

        rows = _counts("skill_read")
        self.assertEqual(len(rows), 1)
        self.assertEqual((rows[0].item_doctype, rows[0].item_name), ("FAC Skill", self.skill().name))
        self.assertEqual(rows[0].count, 1)

        handle_skills_get({"uri": uri})
        self.assertEqual(_counts("skill_read")[0].count, 1)

    def test_skill_read_counted_on_handshake_era(self):
        self._read_skill("modern", SKILL_URI.format(skill_id=self.skill_id))
        self._read_skill("handshake", f"fac://skills/{self.skill_id}")

        self.assertEqual(_counts("skill_read", self.skill().name)[0].count, 2)

    def test_prompt_get_counted(self):
        response = handle_prompts_get({"name": self.prompt_id, "arguments": {"user": "Administrator"}}, 1)
        self.assertIn("result", response)

        rows = _counts("prompt_use")
        self.assertEqual(len(rows), 1)
        self.assertEqual((rows[0].item_doctype, rows[0].item_name), ("Prompt Template", self.prompt().name))
        self.assertEqual(rows[0].count, 1)

    def test_page_open_counted(self):
        name = self.page().name
        get_page(name)

        rows = _counts("page_open")
        self.assertEqual(len(rows), 1)
        self.assertEqual((rows[0].item_doctype, rows[0].item_name, rows[0].count), ("FAC Page", name, 1))

    def test_page_open_survives_get_rollback(self):
        name = self.page().name
        previous_request = getattr(frappe.local, "request", None)
        self.addCleanup(setattr, frappe.local, "request", previous_request)
        set_request(method="GET", path="/api/method/frappe_assistant_core.api.fac_page.get_page")
        frappe.db.savepoint("page_request")
        get_page(name)
        # app.sync_database rolls back everything a GET request wrote
        frappe.db.rollback(save_point="page_request")

        rows = _counts("page_open")
        self.assertEqual([(r.item_name, r.count) for r in rows], [(name, 1)])

    def test_refused_page_not_counted(self):
        name = self.page().name
        # A console frappe.delete_doc(..., force=True) of the installed pack leaves its page behind.
        frappe.db.delete("FAC Installed Pack", self.page().marketplace_pack)
        with self.assertRaises(frappe.PermissionError):
            get_page(name)

        self.assertEqual(_counts("page_open"), [])

    def test_draft_preview_not_counted(self):
        draft = _insert_shared_page(published=0)
        self.assertTrue(get_page(draft)["draft"])

        self.assertEqual(_counts("page_open"), [])

    def test_counting_failure_does_not_break_page_open(self):
        name = self.page().name
        with patch.object(
            type(frappe.cache), "hincrby", autospec=True, side_effect=redis.exceptions.ConnectionError
        ):
            served = get_page(name)

        self.assertEqual(served["title"], self.page().title)
        self.assertEqual(_counts("page_open"), [])


class TestTurnCounting(BaseAssistantTest):
    @classmethod
    def setUpClass(cls):
        _create_usage_table()
        super().setUpClass()

    def setUp(self):
        super().setUp()
        frappe.db.delete(DOCTYPE)
        discard_buffered_usage_counts()
        self.user = self.make_throwaway_user("usage-turn")
        frappe.set_user(self.user)
        self.sid = f"usage-turn-{frappe.generate_hash(length=8)}"
        previous_request = getattr(frappe.local, "request", None)
        self.addCleanup(setattr, frappe.local, "request", previous_request)
        set_request(method="POST", path="/api/method/send_message", headers={"User-Agent": ANDROID_UA})

    def tearDown(self):
        frappe.set_user("Administrator")
        super().tearDown()

    def _start_turn(self, client_type: str = "spa", **kwargs) -> None:
        # can_use_faco reads this site's FAC Cloud registration; production only reaches
        # start_turn once it has said yes.
        with patch.object(messages._relay_pool, "submit", autospec=True), patch(
            "frappe_assistant_core.chat.api.settings.can_use_faco",
            autospec=True,
            return_value={"can_use": True},
        ):
            messages.start_turn(self.sid, "Summarise the overdue invoices", client_type=client_type, **kwargs)

    def test_turn_counted_with_surface(self):
        self._start_turn()

        rows = _counts("turn")
        self.assertEqual(len(rows), 1)
        self.assertEqual((rows[0].item_doctype, rows[0].item_name), ("", "phone_browser"))
        self.assertEqual((rows[0].user, rows[0].count), (self.user, 1))

    def test_raven_turn_outside_a_request_counted(self):
        # Raven's reply job calls start_turn from a worker, where there is no request
        frappe.local.request = None
        self._start_turn(client_type="raven")

        self.assertEqual([(r.item_name, r.count) for r in _counts("turn")], [("raven", 1)])

    def test_surface_lookup_failure_does_not_break_the_turn(self):
        with patch.object(usage, "surface_of", autospec=True, side_effect=Exception("bad header")):
            self._start_turn()

        self.assertEqual(_counts("turn"), [])

    def test_restricted_user_turn_not_counted(self):
        # privacy.restrict_my_processing writes this mirror once AR acknowledges the restriction.
        _set_processing_restricted_flag(self.user, True)
        self._start_turn()

        self.assertEqual(_counts("turn"), [])

    def test_send_anyway_resend_not_counted(self):
        # "Send anyway" resends a turn AR refused for low balance; that refused send was counted.
        self._start_turn(confirm_low_balance=True)

        self.assertEqual(_counts("turn"), [])
