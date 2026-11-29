# frappe_assistant_core/chat/tests/test_connection_capabilities.py
from unittest.mock import ANY, create_autospec, patch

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
