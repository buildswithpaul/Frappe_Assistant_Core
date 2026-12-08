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

"""Tokens for testing a FAC Page as another user, and the reads such a test may run unasked."""

import json
from datetime import timedelta

import frappe
from frappe import _

from frappe_assistant_core.plugins.faco.tools.browser_bridge import MAX_TOTAL_WAIT

# The token is minted before the call is sent, so it must outlive the longest the bridge waits on the widget.
TOKEN_SECONDS = MAX_TOTAL_WAIT + 30

# Must equal PAGE_READ_METHODS in chat/frontend/src/utils/pageFrameHost.js plus is_page_api_method;
# test_page_test_session.py fails when they drift.
PAGE_TEST_READ_METHODS = frozenset(
    {
        "frappe.client.get",
        "frappe.client.get_list",
        "frappe.client.get_count",
        "frappe.client.get_value",
        "frappe.client.get_single_value",
        "frappe.desk.reportview.get",
        "frappe.desk.reportview.get_count",
        "frappe.desk.query_report.run",
        "frappe.desk.form.load.getdoc",
        "frappe_assistant_core.api.fac_page.report_access",
        "frappe.client.has_permission",
        "frappe_assistant_core.api.fac_page.my_roles",
        "frappe_assistant_core.api.fac_page.is_page_api_method",
    }
)


def _key(token: str) -> str:
    return f"fac_page_test:{token}"


def _ended() -> frappe.PermissionError:
    # One message for a missing, expired and foreign token, so a probe learns nothing.
    return frappe.PermissionError(_("This page test has ended. Run it again."))


def _get(token: str) -> dict | None:
    return frappe.cache.get_value(_key(token))


def mint(user: str, page: str) -> str:
    """A token for the current user to run ``page`` as ``user``, valid for TOKEN_SECONDS."""
    token = frappe.generate_hash(length=32)
    # No TTL: on Frappe v15 a TTL'd key misses for the rest of the request. Expiry is expires_at.
    frappe.cache.set_value(
        _key(token),
        {
            "caller": frappe.session.user,
            "user": user,
            "page": page,
            "expires_at": frappe.utils.now_datetime() + timedelta(seconds=TOKEN_SECONDS),
        },
    )
    return token


def load(token: str) -> dict:
    """The session for ``token``, or PermissionError when it is missing, expired or not the caller's."""
    data = _get(token)
    if not data or data["caller"] != frappe.session.user or data["expires_at"] <= frappe.utils.now_datetime():
        raise _ended()
    return {key: data[key] for key in ("caller", "user", "page", "expires_at")}


def _log_key(token: str) -> str:
    return f"{_key(token)}:requests"


def record(token: str, entry: dict) -> None:
    """Append ``entry`` to the token's log. A list push is atomic, so concurrent requests keep theirs."""
    load(token)
    frappe.cache.rpush(_log_key(token), frappe.as_json(entry))


def requests(token: str) -> list[dict]:
    return [json.loads(item) for item in frappe.cache.lrange(_log_key(token), 0, -1)]


def discard(token: str) -> None:
    frappe.cache.delete_value([_key(token), _log_key(token)])
