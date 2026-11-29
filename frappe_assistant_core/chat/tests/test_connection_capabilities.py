# frappe_assistant_core/chat/tests/test_connection_capabilities.py
import base64
import json
from unittest.mock import ANY, create_autospec, patch

import frappe
from assistant_runtime_sdk import ARAPIError, AssistantRuntimeClient
from assistant_runtime_sdk.base import _http_error

from frappe_assistant_core.chat.api import connection_capabilities as cc
from frappe_assistant_core.tests.base_test import BaseAssistantTest

CONNECTIONS = "frappe_assistant_core.chat.api.connections"
FACO_MEMBER = "frappe_assistant_core.chat.api.settings.access._is_faco_member"


def ar_417(message: str, *, with_traceback: bool = True) -> ARAPIError:
    """The ARAPIError the SDK raises for a Frappe 417, built through the SDK's own
    extraction (client._extract_error_payload -> base._http_error).

    The body is the one Frappe returns for frappe.throw(...) in a whitelisted call,
    captured from a real AR on a missing method (frappe/handler.py execute_cmd).
    Production drops the traceback keys, so with_traceback=False keeps only
    exc_type and _server_messages.
    """
    body = {
        "exc_type": "ValidationError",
        "_server_messages": json.dumps(
            [json.dumps({"message": message, "title": "Message", "indicator": "red", "raise_exception": 1})]
        ),
    }
    if with_traceback:
        body["exception"] = f"frappe.exceptions.ValidationError: {message}"
        body["exc"] = json.dumps(["Traceback (most recent call last): ..."])
    msg = AssistantRuntimeClient._extract_error_from_data(body)
    return _http_error(417, {}, msg, body, Exception("417 Client Error"))


def missing_method(method: str, *, with_traceback: bool = True) -> ARAPIError:
    """AR that predates ``method``: Frappe cannot resolve the dotted path."""
    module, _sep, name = method.rpartition(".")
    return ar_417(
        f"Failed to get method for command {method} with module '{module}' has no attribute '{name}'",
        with_traceback=with_traceback,
    )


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

    def test_the_stored_blocked_uris_pass_through(self):
        # AR list_skills returns blocked_uris beside skills (mcp_servers.py list_skills).
        self.client.list_skills.return_value = {"skills": [], "blocked_uris": ["x://s/gone"]}
        self.assertEqual(
            cc.list_connection_skills("GitHub"),
            {"supported": True, "skills": [], "blocked_uris": ["x://s/gone"]},
        )

    def test_an_ar_without_skills_reads_unsupported(self):
        self.client.list_skills.side_effect = ARAPIError("not found", status_code=404)
        self.assertEqual(cc.list_connection_skills("GitHub"), {"supported": False, "skills": []})

    def test_an_sdk_without_the_method_reads_unsupported(self):
        # an older pinned SDK simply has no attribute; autospec of the new SDK can't express that, so delete it
        del self.client.list_skills
        self.assertFalse(cc.list_connection_skills("GitHub")["supported"])

    def test_an_ar_that_predates_each_endpoint_reads_unsupported(self):
        cases = {
            "list_skills": (lambda: cc.list_connection_skills("GitHub"), "list_skills"),
            "set_skill_visibility": (
                lambda: cc.set_connection_skill_visibility("GitHub", ["x://s"]),
                "set_skill_visibility",
            ),
            "list_resources": (lambda: cc.list_connection_resources("GitHub"), "list_resources"),
            "read_resource": (lambda: cc.read_connection_resource("GitHub", "x://r"), "read_resource"),
        }
        for method, (call, sdk_method) in cases.items():
            for with_traceback in (True, False):
                with self.subTest(method=method, with_traceback=with_traceback):
                    getattr(self.client, sdk_method).side_effect = missing_method(
                        f"assistant_runtime.api.users.skills.{method}", with_traceback=with_traceback
                    )
                    self.assertFalse(call()["supported"])

    def test_another_417_still_raises(self):
        # AR's own frappe.throw for an unknown server: the endpoint exists, so it is an error.
        self.client.list_resources.side_effect = ar_417("MCP server 'Gone' not found for user")
        with self.assertRaises(ARAPIError):
            cc.list_connection_resources("Gone")

    def test_an_attribute_error_inside_the_sdk_still_raises(self):
        # The method exists; a bug inside it must not pass for an older SDK.
        self.client.list_skills.side_effect = AttributeError("'NoneType' object has no attribute 'get'")
        with self.assertRaises(AttributeError):
            cc.list_connection_skills("GitHub")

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

    def test_an_oauth_failure_listing_resources_comes_back_with_reconnect(self):
        # AR answers HTTP 200 with _handle_oauth_error's body (resources.py:174, prompts.py:398-402).
        self.client.list_resources.return_value = {
            "error": "Refresh token expired",
            "error_code": "REFRESH_TOKEN_EXPIRED",
            "action_required": "re_authorize",
        }
        r = cc.list_connection_resources("Notion")
        self.assertEqual(
            (r["supported"], r["resources"], r["error"], r["action_required"]),
            (True, [], "Refresh token expired", True),
        )

    def test_a_server_failure_beside_empty_resources_is_passed_through(self):
        # A per-server failure lands in errors[] beside resources: [] (resources.py:155-163).
        self.client.list_resources.return_value = {
            "resources": [],
            "servers_queried": [],
            "errors": [{"server": "Notion", "error": "Connection refused"}],
        }
        r = cc.list_connection_resources("Notion")
        self.assertEqual((r["error"], r["action_required"]), ("Connection refused", False))

    def test_a_clean_listing_has_no_error(self):
        # AR sends errors: None when every server answered (resources.py:163).
        self.client.list_resources.return_value = {
            "resources": [{"uri": "Notion:n://p/1", "original_uri": "n://p/1", "server": "Notion"}],
            "servers_queried": ["Notion"],
            "errors": None,
        }
        r = cc.list_connection_resources("Notion")
        self.assertEqual((r["error"], r["action_required"]), (None, False))

    def test_a_missing_resource_is_refused_with_ars_message(self):
        # resources.py:263-266: an empty contents list answers 200 with RESOURCE_NOT_FOUND.
        self.client.read_resource.return_value = {
            "error": "Resource not found: n://p/1",
            "error_code": "RESOURCE_NOT_FOUND",
        }
        r = cc.read_connection_resource("Notion", "n://p/1")
        self.assertEqual(r["refused"], "Resource not found: n://p/1")

    def test_an_oauth_failure_reading_says_to_reconnect(self):
        # resources.py:292 -> prompts.py:398-402.
        self.client.read_resource.return_value = {
            "error": "No refresh token",
            "error_code": "NO_REFRESH_TOKEN",
            "action_required": "re_authorize",
        }
        r = cc.read_connection_resource("Notion", "n://p/1")
        self.assertTrue(r["refused"].startswith("No refresh token"))
        self.assertIn("Reconnect Notion", r["refused"])

    def test_a_pdf_without_a_blob_is_refused_for_its_type(self):
        # AR keeps blob only for images within its cap (resources.py:276-285): a PDF is "" + size.
        self.client.read_resource.return_value = {
            "uri": "n://f/spec.pdf",
            "content": "",
            "mimeType": "application/pdf",
            "server": "Notion",
            "size": 48_213,
        }
        r = cc.read_connection_resource("Notion", "n://f/spec.pdf")
        self.assertIn("application/pdf", r["refused"])

    def test_an_image_over_ars_cap_is_refused_for_its_size(self):
        # Same AR branch: an image over RESOURCE_IMAGE_MAX_BYTES arrives with no blob.
        self.client.read_resource.return_value = {
            "uri": "n://i/big.png",
            "content": "",
            "mimeType": "image/png",
            "server": "Notion",
            "size": 6 * 1024 * 1024,
        }
        self.assertIn("MB", cc.read_connection_resource("Notion", "n://i/big.png")["refused"])

    def test_an_empty_text_resource_is_still_empty(self):
        # resources.py:278: a text item with no text reads back as content "" and size 0.
        self.client.read_resource.return_value = {
            "uri": "n://p/blank",
            "content": "",
            "mimeType": "text/markdown",
            "server": "Notion",
            "size": 0,
        }
        self.assertIn("empty", cc.read_connection_resource("Notion", "n://p/blank")["refused"])

    def test_csv_json_and_xml_go_without_the_source_header(self):
        cases = {
            "text/csv": ("name,qty\nbolt,4\n", "stock.csv"),
            "application/json": ('{"a": 1}', "stock.json"),
            "application/xml": ("<a>1</a>", "stock.xml"),
        }
        for mime, (body, file_name) in cases.items():
            with self.subTest(mime=mime):
                # resources.py:276-282: text resources arrive as content + mimeType.
                self.client.read_resource.return_value = {
                    "uri": "n://f/stock",
                    "content": body,
                    "mimeType": mime,
                    "server": "Notion",
                    "size": len(body),
                }
                r = cc.read_connection_resource("Notion", "n://f/stock", name="stock")
                self.assertEqual((r["file_name"], r["text"]), (file_name, body))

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
