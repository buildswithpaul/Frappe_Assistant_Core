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

"""The settings page shows the newest handshake version FAC negotiates. A Single field does not
pick up a changed schema default on a site whose row already exists, so write it here."""

import frappe

from frappe_assistant_core.mcp.protocol import LATEST_HANDSHAKE_VERSION


def execute():
    frappe.db.set_single_value("Assistant Core Settings", "mcp_protocol_version", LATEST_HANDSHAKE_VERSION)
