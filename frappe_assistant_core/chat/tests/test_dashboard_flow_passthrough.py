"""The billing dashboard must carry AR's ``usage.flow`` block to the SPA untouched.

The Credits tab shows what Flow used and whether Flow is paused from that block, so a
reshaping of ``usage`` in ``_build_dashboard_response`` would silently hide it.
"""

from types import SimpleNamespace
from unittest.mock import patch

from frappe_assistant_core.tests.base_test import IntegrationTestCase

SNAPSHOT = "frappe_assistant_core.chat.quota_cache.get_quota_snapshot"
FLOW = {"connected": True, "credits_used": 3200, "since": "2026-12-01", "paused": False}


class TestDashboardFlowPassthrough(IntegrationTestCase):
    def _dashboard(self, usage):
        from frappe_assistant_core.chat.api.billing._internal import _build_dashboard_response

        settings = SimpleNamespace(registration_status="Registered")
        with patch(SNAPSHOT, return_value={"plan": "Free", "quota_total": 500, "quota_used": 0}):
            return _build_dashboard_response(usage, settings)

    def test_flow_block_survives_unchanged(self):
        # AR's usage dashboard returns usage.flow; FAC returns `usage` whole.
        response = self._dashboard({"flow": dict(FLOW), "billing": {"currency": "USD"}})

        self.assertEqual(response["usage"]["flow"], FLOW)

    def test_older_ar_without_flow_adds_none(self):
        # An AR that predates the block sends no `flow` key; FAC must not invent one.
        response = self._dashboard({"billing": {"currency": "USD"}})

        self.assertNotIn("flow", response["usage"])
