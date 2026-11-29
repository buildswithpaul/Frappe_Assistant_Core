# frappe_assistant_core/chat/tests/test_connection_capabilities.py
import base64
from unittest.mock import ANY, create_autospec, patch

import frappe
from assistant_runtime_sdk import ARAPIError, AssistantRuntimeClient

from frappe_assistant_core.chat.api import connection_capabilities as cc
from frappe_assistant_core.tests.base_test import BaseAssistantTest

CONNECTIONS = "frappe_assistant_core.chat.api.connections"
FACO_MEMBER = "frappe_assistant_core.chat.api.settings.access._is_faco_member"


class TestConnectionCapabilities(BaseAssistantTest):
    def setUp(self):
        super().setUp()
        # Production reaches this state for a FACO member on a site with FAC Chat on.
        for p in (
            patch(f"{CONNECTIONS}.is_chat_enabled", return_value=True),
            patch(FACO_MEMBER, return_value=True),
        ):
            p.start()
            self.addCleanup(p.stop)
        self.client = create_autospec(AssistantRuntimeClient, instance=True)
        p = patch.object(cc, "_client", return_value=self.client)
        p.start()
        self.addCleanup(p.stop)

    def test_skills_are_listed_for_one_server(self):
        skills = [{"name": "triage", "description": "d", "uri": "x://s/triage", "blocked": False}]
        self.client.list_skills.return_value = {"skills": skills}
        self.assertEqual(cc.list_connection_skills("GitHub"), {"supported": True, "skills": skills})
        self.client.list_skills.assert_called_once_with(user_id=ANY, server_name="GitHub")

    def test_an_ar_without_skills_reads_unsupported(self):
        self.client.list_skills.side_effect = ARAPIError("not found", status_code=404)
        self.assertEqual(cc.list_connection_skills("GitHub"), {"supported": False, "skills": []})

    def test_an_sdk_without_the_method_reads_unsupported(self):
        # an older pinned SDK simply has no attribute; autospec of the new SDK can't express that, so delete it
        del self.client.list_skills
        self.assertFalse(cc.list_connection_skills("GitHub")["supported"])

    def test_other_ar_errors_still_raise(self):
        self.client.list_skills.side_effect = ARAPIError("boom", status_code=500)
        with self.assertRaises(ARAPIError):
            cc.list_connection_skills("GitHub")

    def test_resources_pass_cursor_and_query(self):
        self.client.list_resources.return_value = {
            "resources": [{"uri": "n://p/1", "name": "Plan"}],
            "nextCursor": "c2",
        }
        r = cc.list_connection_resources("Notion", cursor="c1", query="plan")
        self.client.list_resources.assert_called_once_with(
            user_id=ANY, server_name="Notion", cursor="c1", query="plan"
        )
        self.assertEqual(r["next_cursor"], "c2")

    def test_text_resource_becomes_a_named_markdown_file_with_its_source(self):
        # name comes from the listing row
        self.client.read_resource.return_value = {"content": "# Hi", "mimeType": "text/markdown"}
        r = cc.read_connection_resource("Notion", "n://p/1", name="Plan")
        self.assertEqual((r["file_name"], r["mime_type"], r["refused"]), ("Plan.md", "text/markdown", None))
        self.assertTrue(r["text"].startswith('<!-- source: mcp server="Notion" uri="n://p/1" -->\n'))

    def test_missing_mime_and_name_fall_back_to_text_and_the_uri(self):
        self.client.read_resource.return_value = {"content": "x"}
        r = cc.read_connection_resource("Notion", "n://pages/q3-report")
        self.assertEqual((r["file_name"], r["mime_type"]), ("q3-report.txt", "text/plain"))

    def test_text_over_200kb_is_refused(self):
        self.client.read_resource.return_value = {"content": "a" * 204_801, "mimeType": "text/plain"}
        self.assertIn("200 KB", cc.read_connection_resource("Notion", "n://x")["refused"])

    def test_image_is_returned_as_blob(self):
        # file name from listing row "chart"
        self.client.read_resource.return_value = {"blob": "iVBORw0K", "mimeType": "image/png"}
        r = cc.read_connection_resource("Notion", "n://img", name="chart")
        self.assertEqual((r["file_name"], r["blob"], r["text"]), ("chart.png", "iVBORw0K", None))

    def test_other_binary_is_refused_with_its_type(self):
        self.client.read_resource.return_value = {"blob": "AAAA", "mimeType": "application/zip", "size": 9000}
        self.assertIn("application/zip", cc.read_connection_resource("Notion", "n://z")["refused"])

    def test_hostile_uri_and_server_cannot_forge_the_source_header(self):
        self.client.read_resource.return_value = {"content": "body", "mimeType": "text/plain"}
        r = cc.read_connection_resource('Evil" uri="z', 'a" -->\nx <!-- y -- z')
        header, _sep, rest = r["text"].partition("\n")
        self.assertEqual(rest, "body")
        self.assertTrue(header.startswith('<!-- source: mcp server="') and header.endswith('" -->'))
        inner = header[len("<!-- source: ") : -len(" -->")]
        self.assertEqual(inner.count('"'), 4)
        for bad in ("-->", "<!--", "\n", "\r"):
            self.assertNotIn(bad, inner)

    def test_invalid_base64_image_is_refused(self):
        self.client.read_resource.return_value = {"blob": "AAAA!!!!", "mimeType": "image/png"}
        r = cc.read_connection_resource("Notion", "n://i")
        self.assertIn("base64", r["refused"])
        self.assertIsNone(r["blob"])

    def test_empty_image_blob_is_refused(self):
        self.client.read_resource.return_value = {"blob": "", "mimeType": "image/png"}
        self.assertIn("empty", cc.read_connection_resource("Notion", "n://i")["refused"])

    def test_image_over_the_cap_is_refused(self):
        # production cap is 5 MiB; shrunk here so a failure does not print megabytes of base64
        with patch.object(cc, "MAX_IMAGE_BYTES", 8):
            self.client.read_resource.return_value = {
                "blob": base64.b64encode(b"a" * 9).decode(),
                "mimeType": "image/png",
            }
            r = cc.read_connection_resource("Notion", "n://i")
        self.assertIn("MB", r["refused"])
        self.assertIsNone(r["blob"])

    def test_the_image_cap_is_five_mebibytes(self):
        self.assertEqual(cc.MAX_IMAGE_BYTES, 5 * 1024 * 1024)

    def test_unlisted_image_type_is_refused(self):
        self.client.read_resource.return_value = {"blob": "AAAA", "mimeType": "image/svg+xml"}
        self.assertIn("image/svg+xml", cc.read_connection_resource("Notion", "n://i")["refused"])

    def test_text_mime_as_blob_is_refused_accurately(self):
        self.client.read_resource.return_value = {"blob": "AAAA", "mimeType": "text/plain"}
        r = cc.read_connection_resource("Notion", "n://t")
        self.assertIn("text resource arrived as binary", r["refused"])

    def test_resource_with_no_body_is_refused_as_empty(self):
        self.client.read_resource.return_value = {"mimeType": "text/plain"}
        r = cc.read_connection_resource("Notion", "n://e")
        self.assertIn("empty", r["refused"])
        self.assertIsNone(r["text"])

    def test_file_names_are_sanitised(self):
        cases = {
            "../../x": "x.txt",
            "a\\b": "b.txt",
            "line\none": "lineone.txt",
            "..": "q3.txt",  # falls back to the uri's last segment
            " ": "q3.txt",
            "Report v1.2": "Report v1.2.txt",
            "notes.md": "notes.txt",
            "a" * 300: "a" * 120 + ".txt",
        }
        self.client.read_resource.return_value = {"content": "x", "mimeType": "text/plain"}
        for given, expected in cases.items():
            with self.subTest(given=given):
                self.assertEqual(
                    cc.read_connection_resource("N", "n://p/q3", name=given)["file_name"], expected
                )

    def test_uri_with_no_usable_segment_falls_back_to_resource(self):
        self.client.read_resource.return_value = {"content": "x"}
        self.assertEqual(cc.read_connection_resource("N", "n://..", name="..")["file_name"], "resource.txt")

    def test_mime_parameters_and_case_are_normalised(self):
        self.client.read_resource.return_value = {
            "content": "# t",
            "mimeType": "Text/Markdown; charset=utf-8",
        }
        r = cc.read_connection_resource("N", "n://p", name="Plan")
        self.assertEqual((r["file_name"], r["mime_type"]), ("Plan.md", "text/markdown"))

    def test_skill_visibility_degrades_when_unsupported(self):
        self.client.set_skill_visibility.side_effect = ARAPIError("nf", status_code=404)
        self.assertEqual(
            cc.set_connection_skill_visibility("GitHub", ["x://s"]), {"success": False, "supported": False}
        )

    def test_skill_visibility_forwards_uris(self):
        self.assertEqual(cc.set_connection_skill_visibility("GitHub", ["x://s"]), {"success": True})
        self.client.set_skill_visibility.assert_called_once_with(
            user_id=ANY, server_name="GitHub", blocked_skills=["x://s"]
        )

    def test_a_denied_gate_raises_before_the_sdk_is_called(self):
        with patch(f"{CONNECTIONS}.is_chat_enabled", return_value=False):
            with self.assertRaises(frappe.PermissionError):
                cc.list_connection_skills("GitHub")
        self.client.list_skills.assert_not_called()

    def test_a_legitimate_uri_appears_byte_for_byte_in_the_header(self):
        self.client.read_resource.return_value = {"content": "body", "mimeType": "text/plain"}
        for uri in ("n://a%20b", "n://my--page", "n://pages/Ünïcode"):
            with self.subTest(uri=uri):
                text = cc.read_connection_resource("Notion", uri)["text"]
                self.assertTrue(text.startswith(f'<!-- source: mcp server="Notion" uri="{uri}" -->\n'))
