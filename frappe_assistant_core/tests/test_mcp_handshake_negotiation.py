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

"""MCP Phase 1 (#34776): what a client on the initialize handshake is told."""

from collections import OrderedDict

from frappe_assistant_core import __version__
from frappe_assistant_core.mcp.protocol import (
    HANDSHAKE_VERSIONS,
    LATEST_HANDSHAKE_VERSION,
    era_of,
    negotiate_handshake_version,
)
from frappe_assistant_core.tests.base_test import BaseAssistantTest
from frappe_assistant_core.tests.test_mcp_modern_era import _json, _send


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
