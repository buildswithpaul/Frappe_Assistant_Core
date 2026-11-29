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

"""MCP Phase 1 (#34776): what a client on the initialize handshake is told, and which browser
origins may reach the MCP endpoint at all."""

import json
from collections import OrderedDict
from unittest.mock import patch

import frappe
from werkzeug.datastructures import Headers
from werkzeug.test import EnvironBuilder
from werkzeug.wrappers import Request

from frappe_assistant_core import __version__
from frappe_assistant_core.api import fac_endpoint
from frappe_assistant_core.mcp.protocol import (
    HANDSHAKE_VERSIONS,
    LATEST_HANDSHAKE_VERSION,
    era_of,
    negotiate_handshake_version,
    origin_allowed,
)
from frappe_assistant_core.tests.base_test import BaseAssistantTest
from frappe_assistant_core.tests.test_mcp_modern_era import MCP_ENDPOINT_PATH, _json, _send

SITE = "https://erp.example.com"


def _initialize(requested) -> dict:
    params = {"clientInfo": {"name": "t"}}
    if requested is not None:
        params["protocolVersion"] = requested
    body = {"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": params}
    return _json(_send(body))["result"]


class TestHandshakeNegotiation(BaseAssistantTest):
    def test_every_supported_version_is_echoed(self):
        for version in ("2024-11-05", "2025-03-26", "2025-06-18", "2025-11-25"):
            with self.subTest(version=version):
                self.assertEqual(_initialize(version)["protocolVersion"], version)

    def test_unknown_version_is_offered_the_latest(self):
        self.assertEqual(LATEST_HANDSHAKE_VERSION, "2025-11-25")
        for requested in ("2030-01-01", "2026-07-28", None, 20250618):
            with self.subTest(requested=requested):
                self.assertEqual(_initialize(requested)["protocolVersion"], "2025-11-25")

    def test_server_version_is_the_installed_fac(self):
        self.assertEqual(_initialize("2025-11-25")["serverInfo"]["version"], __version__)

    def test_2025_11_25_header_is_handshake_era(self):
        """After initialize the client sends the negotiated version on every request."""
        self.assertIn("2025-11-25", HANDSHAKE_VERSIONS)
        self.assertEqual(era_of("tools/list", "2025-11-25"), "handshake")

    def test_negotiation_ignores_a_non_string(self):
        self.assertEqual(negotiate_handshake_version(["2025-06-18"]), LATEST_HANDSHAKE_VERSION)


class TestToolsListOrder(BaseAssistantTest):
    def test_tools_come_back_sorted_and_stable(self):
        tool = {"description": "d", "inputSchema": {"type": "object"}}
        # A registry in the order plugins happened to load, which varies between sites and calls.
        registry = OrderedDict((name, {**tool, "name": name}) for name in ("zeta", "alpha", "mid"))
        body = {"jsonrpc": "2.0", "id": 1, "method": "tools/list", "params": {}}

        first = [t["name"] for t in _json(_send(body, {}, registry))["result"]["tools"]]
        second = [t["name"] for t in _json(_send(body, {}, registry))["result"]["tools"]]

        self.assertEqual(first, ["alpha", "mid", "zeta"])
        self.assertEqual(first, second)


class TestOriginAllowed(BaseAssistantTest):
    def test_no_origin_is_allowed(self):
        self.assertTrue(origin_allowed(None, [SITE], []))

    def test_site_origin_is_allowed(self):
        self.assertTrue(origin_allowed("https://ERP.example.com", [SITE + "/"], []))

    def test_default_port_matches(self):
        self.assertTrue(origin_allowed("https://erp.example.com:443", [SITE], []))

    def test_other_port_is_another_origin(self):
        self.assertFalse(origin_allowed("https://erp.example.com:8443", [SITE], []))

    def test_foreign_origin_is_refused(self):
        self.assertFalse(origin_allowed("https://evil.example", [SITE], []))

    def test_opaque_origin_is_refused(self):
        self.assertFalse(origin_allowed("null", [SITE], []))

    def test_allowed_origin(self):
        self.assertTrue(origin_allowed("http://localhost:6274", [SITE], ["http://localhost:6274"]))

    def test_wildcard_allows_any(self):
        self.assertTrue(origin_allowed("https://evil.example", [SITE], ["*"]))


class TestEndpointOrigin(BaseAssistantTest):
    """Through the real endpoint: the Origin gate runs before authentication, so a refused origin
    is 403 and an accepted one goes on to the 401 every unauthenticated request gets."""

    def _post(self, origin: str | None, host: str | None = None):
        headers = {"Origin": origin} if origin else {}
        if host:
            headers["Host"] = host
        body = {"jsonrpc": "2.0", "id": 1, "method": "tools/list", "params": {}}
        builder = EnvironBuilder(
            method="POST",
            path=MCP_ENDPOINT_PATH,
            headers=Headers(headers),
            data=json.dumps(body),
            content_type="application/json",
        )
        original = getattr(frappe.local, "request", None)
        frappe.local.request = Request(builder.get_environ())
        try:
            return fac_endpoint.handle_mcp()
        finally:
            frappe.local.request = original

    def test_foreign_origin_is_403(self):
        response = self._post("https://evil.example")
        self.assertEqual(response.status_code, 403)
        self.assertEqual(json.loads(response.get_data(as_text=True))["error"]["code"], -32600)

    def test_rebound_hostname_is_403(self):
        """DNS rebinding: the attacker's hostname now resolves to this server, so the browser sends
        it as both Host and Origin. Matching the Origin against the request's own URL would pass."""
        # A fresh bench sets no host_name, which is when the site URL could come from the request.
        with patch.dict(frappe.conf, {"host_name": None}):
            self.assertEqual(self._post("http://evil.example", host="evil.example").status_code, 403)

    def test_no_origin_reaches_authentication(self):
        self.assertEqual(self._post(None).status_code, 401)

    def test_site_origin_reaches_authentication(self):
        own = frappe.utils.get_url(allow_header_override=False)
        self.assertEqual(self._post(own).status_code, 401)

    def test_administrator_allowed_origin_reaches_authentication(self):
        # An administrator lists MCP Inspector's origin in site_config.json to test from a browser.
        with patch.dict(frappe.conf, {"oauth_cors_allowed_origins": ["http://localhost:6274"]}):
            self.assertEqual(self._post("http://localhost:6274").status_code, 401)
