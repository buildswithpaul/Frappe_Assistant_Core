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

"""A page test token names who may use it, who the page runs as, and for how long."""

import copy
import re
from datetime import timedelta
from pathlib import Path
from unittest.mock import patch

import frappe
from frappe.utils import now_datetime

from frappe_assistant_core.plugins.faco.tools.browser_bridge import MAX_TOTAL_WAIT
from frappe_assistant_core.tests.base_test import BaseAssistantTest
from frappe_assistant_core.utils import page_test_session
from frappe_assistant_core.utils.page_test_session import (
    PAGE_TEST_READ_METHODS,
    TOKEN_SECONDS,
    discard,
    load,
    mint,
    record,
    requests,
)
from frappe_assistant_core.utils.user_context import run_as

TEST_USER = "test1@example.com"
HOST_JS = Path(frappe.get_app_path("frappe_assistant_core")) / "chat/frontend/src/utils/pageFrameHost.js"


class TestPageTestSession(BaseAssistantTest):
    def setUp(self):
        super().setUp()
        self.token = mint(TEST_USER, "Some Page")
        self.addCleanup(discard, self.token)

    def test_a_minted_token_loads_for_its_caller(self):
        session = load(self.token)

        self.assertEqual(session["user"], TEST_USER)
        self.assertEqual(session["page"], "Some Page")
        self.assertEqual(session["caller"], frappe.session.user)

    def test_another_caller_is_refused(self):
        other = "page-test-other@example.invalid"
        # Production reaches this state when another System Manager opens the same token URL.
        frappe.get_doc(
            {
                "doctype": "User",
                "email": other,
                "first_name": "Other",
                "enabled": 1,
                "send_welcome_email": 0,
                "roles": [{"role": "System Manager"}],
            }
        ).insert(ignore_permissions=True)

        with run_as(other):
            with self.assertRaises(frappe.PermissionError) as raised:
                load(self.token)

        self.assertNotIn("@", str(raised.exception))

    def test_an_expired_token_is_refused(self):
        later = now_datetime() + timedelta(seconds=TOKEN_SECONDS + 1)

        with patch.object(page_test_session.frappe.utils, "now_datetime", autospec=True, return_value=later):
            with self.assertRaises(frappe.PermissionError):
                load(self.token)

    def test_a_token_outlives_the_bridges_longest_wait(self):
        # Production: the widget's approval wait can run up to MAX_TOTAL_WAIT before the page's first call.
        later = now_datetime() + timedelta(seconds=MAX_TOTAL_WAIT - 1)

        with patch.object(page_test_session.frappe.utils, "now_datetime", autospec=True, return_value=later):
            self.assertEqual(load(self.token)["user"], TEST_USER)

    def test_a_missing_token_is_refused_with_the_same_message(self):
        with self.assertRaises(frappe.PermissionError) as missing:
            load("no-such-token")
        with patch.object(
            page_test_session.frappe.utils,
            "now_datetime",
            autospec=True,
            return_value=now_datetime() + timedelta(seconds=TOKEN_SECONDS + 1),
        ):
            with self.assertRaises(frappe.PermissionError) as expired:
                load(self.token)

        self.assertEqual(str(missing.exception), str(expired.exception))

    def test_record_and_requests(self):
        record(self.token, {"method": "a"})
        record(self.token, {"method": "b"})

        self.assertEqual(requests(self.token), [{"method": "a"}, {"method": "b"}])

    def test_overlapping_records_both_survive(self):
        # Two requests that both read the session before either wrote, as concurrent page loads do.
        stale = page_test_session._get(self.token)

        with patch.object(
            page_test_session, "_get", autospec=True, side_effect=lambda _: copy.deepcopy(stale)
        ):
            record(self.token, {"method": "a"})
            record(self.token, {"method": "b"})

        self.assertEqual(requests(self.token), [{"method": "a"}, {"method": "b"}])

    def test_discard_ends_the_token(self):
        discard(self.token)

        with self.assertRaises(frappe.PermissionError):
            load(self.token)

    def test_read_list_matches_the_page_host(self):
        source = HOST_JS.read_text()
        found = re.search(r"PAGE_READ_METHODS = new Set\(\[(.*?)\]\)", source, re.S)
        self.assertIsNotNone(found, "PAGE_READ_METHODS not found in pageFrameHost.js")
        block = found.group(1)
        js_methods = set(re.findall(r"\"([^\"]+)\"", block))

        self.assertEqual(
            js_methods | {"frappe_assistant_core.api.fac_page.is_page_api_method"},
            set(PAGE_TEST_READ_METHODS),
        )
