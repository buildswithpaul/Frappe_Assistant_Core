# frappe_assistant_core/chat/tests/test_connectors_api.py
from unittest.mock import ANY, create_autospec, patch

import frappe
from assistant_runtime_sdk import ARAPIError, AssistantRuntimeClient

from frappe_assistant_core.chat import icon_url
from frappe_assistant_core.chat.api import connectors
from frappe_assistant_core.chat.tests.test_connection_capabilities import missing_method
from frappe_assistant_core.tests.base_test import BaseAssistantTest

CONNECTIONS = "frappe_assistant_core.chat.api.connections"
FACO_MEMBER = "frappe_assistant_core.chat.api.settings.access._is_faco_member"


class TestConnectorsApi(BaseAssistantTest):
    def setUp(self):
        super().setUp()
        # Production reaches this state for a FACO member on a site with FAC Chat on.
        chat_enabled = patch(f"{CONNECTIONS}.is_chat_enabled", return_value=True)
        chat_enabled.start()
        self.addCleanup(chat_enabled.stop)
        member = patch(FACO_MEMBER, return_value=True)
        member.start()
        self.addCleanup(member.stop)
        self.client = create_autospec(AssistantRuntimeClient, instance=True)
        p = patch.object(connectors, "_client", return_value=self.client)
        p.start()
        self.addCleanup(p.stop)

    def test_lists_connectors(self):
        rows = [{"slug": "google-workspace", "title": "Google Workspace", "apps": []}]
        self.client.list_connectors.return_value = {"connectors": rows}
        listed = {"supported": True, "connectors": [{**rows[0], "icon": None}]}
        self.assertEqual(connectors.list_connectors(), listed)
        self.client.list_connectors.assert_called_once_with(user_id=ANY)

    def test_icons_resolve_against_the_ar_base_url(self):
        # AR's Attach Image field stores a site-relative path, so production sends "/files/x.png".
        cases = {
            "/files/x.png": "https://ar.example/files/x.png",
            "files/x.png": "https://ar.example/files/x.png",
            "https://cdn.example/x.png": "https://cdn.example/x.png",
            "http://cdn.example/x.png": None,
            "javascript:alert(1)": None,
            "data:image/png;base64,AAAA": None,
            "//evil.example/x.png": None,
            "": None,
            None: None,
        }
        self.client.list_connectors.return_value = {
            "connectors": [{"slug": str(i), "icon": icon} for i, icon in enumerate(cases)]
        }
        with patch.object(icon_url, "get_fac_cloud_url", return_value="https://ar.example"):
            listed = connectors.list_connectors()["connectors"]
        for row, (icon, expected) in zip(listed, cases.items()):
            with self.subTest(icon=icon):
                self.assertEqual(row["icon"], expected)

    def test_app_icons_resolve_and_unsafe_ones_drop(self):
        # AR's catalog sends each app's icon as a site-relative path; a hostile catalog could send others.
        icons = ["/files/g.svg", "https://cdn.example/g.svg", "http://x/g.svg", "javascript:alert(1)", None]
        apps = [{"key": str(i), "icon": icon} for i, icon in enumerate(icons)]
        self.client.list_connectors.return_value = {
            "connectors": [{"slug": "a", "apps": apps}, {"slug": "b"}, {"slug": "c", "apps": [{"key": "k"}]}]
        }
        with patch.object(icon_url, "get_fac_cloud_url", return_value="https://ar.example"):
            rows = connectors.list_connectors()["connectors"]
        expected = ["https://ar.example/files/g.svg", "https://cdn.example/g.svg", None, None, None]
        self.assertEqual([app["icon"] for app in rows[0]["apps"]], expected)
        self.assertNotIn("apps", rows[1])
        self.assertIsNone(rows[2]["apps"][0]["icon"])

    def test_an_ar_without_the_catalog_reads_unsupported(self):
        self.client.list_connectors.side_effect = ARAPIError("not found", status_code=404)
        self.assertEqual(connectors.list_connectors(), {"supported": False, "connectors": []})

    def test_an_ar_that_predates_the_catalog_reads_unsupported(self):
        # Frappe's real answer for an unknown method is 417, not 404.
        self.client.list_connectors.side_effect = missing_method(
            "assistant_runtime.api.connectors.list_connectors"
        )
        self.assertEqual(connectors.list_connectors(), {"supported": False, "connectors": []})
        self.client.begin_connector_connect.side_effect = missing_method(
            "assistant_runtime.api.connectors.begin_connector_connect", with_traceback=False
        )
        self.assertEqual(connectors.begin_connector_connect("notion", ["pages"]), {"supported": False})

    def test_begin_passes_app_keys_and_key(self):
        self.client.begin_connector_connect.return_value = {"authorize_url": "https://x", "handle": "h"}
        result = connectors.begin_connector_connect("google-workspace", ["gmail"])
        self.assertEqual(result, {"authorize_url": "https://x", "handle": "h"})
        self.client.begin_connector_connect.assert_called_once_with(
            user_id=ANY, connector="google-workspace", app_keys=["gmail"], api_key=None
        )

    def test_begin_parses_app_keys_sent_as_json_and_passes_the_key(self):
        connectors.begin_connector_connect("notion", '["pages", "db"]', api_key=" secret ")
        self.client.begin_connector_connect.assert_called_once_with(
            user_id=ANY, connector="notion", app_keys=["pages", "db"], api_key="secret"
        )

    def test_begin_refuses_without_chat_access(self):
        # Production reaches this for a user on a site where FAC Chat is switched off.
        with patch(f"{CONNECTIONS}.is_chat_enabled", return_value=False):
            with self.assertRaises(frappe.PermissionError):
                connectors.begin_connector_connect("google-workspace", ["gmail"])
        self.client.begin_connector_connect.assert_not_called()

    def test_blank_api_key_is_sent_as_none(self):
        for blank in ("", "   "):
            self.client.begin_connector_connect.reset_mock()
            connectors.begin_connector_connect("notion", ["pages"], api_key=blank)
            self.assertIsNone(self.client.begin_connector_connect.call_args.kwargs["api_key"])

    def test_malformed_app_keys_are_refused_before_the_sdk_is_called(self):
        for bad in ("not json", "5", "{}", "null", "[]", '[""]', "[1]", [], [""], "   "):
            with self.subTest(app_keys=bad):
                with self.assertRaises(frappe.ValidationError):
                    connectors.begin_connector_connect("notion", bad)
        self.client.begin_connector_connect.assert_not_called()

    def test_begin_on_an_ar_without_the_catalog_reads_unsupported(self):
        self.client.begin_connector_connect.side_effect = ARAPIError("not found", status_code=404)
        self.assertEqual(connectors.begin_connector_connect("notion", ["pages"]), {"supported": False})

    def test_begin_on_an_sdk_without_the_method_reads_unsupported(self):
        # an older pinned SDK has no attribute; autospec of the new SDK can't express that, so delete it
        del self.client.begin_connector_connect
        self.assertEqual(connectors.begin_connector_connect("notion", ["pages"]), {"supported": False})
