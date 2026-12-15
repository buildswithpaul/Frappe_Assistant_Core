# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""The security policy of FAC Chat and page apps, as the sandboxed frame of a FAC Page inherits it."""

import frappe
from frappe.utils import set_request
from werkzeug.datastructures import Headers

from frappe_assistant_core.chat.utils.security_headers import apply_spa_headers, spa_headers
from frappe_assistant_core.tests.base_test import BaseAssistantTest


def _directives(policy: str) -> dict[str, list[str]]:
    return {name: sources for name, *sources in (part.split() for part in policy.split(";"))}


class TestSpaSecurityHeaders(BaseAssistantTest):
    def policy(self, host: str) -> dict[str, list[str]]:
        set_request(method="GET", path="/copilot", headers={"Host": host})
        return _directives(spa_headers()["Content-Security-Policy"])

    def test_names_the_paths_a_page_frame_loads_from(self):
        # Safari matches nothing to 'self' in a sandboxed frame, so it refused fac_page_frame.js and
        # every page that runs in a frame showed "Part of this page didn't load."
        for host in ("erp.example.com", "erp.example.com:8080"):
            policy = self.policy(host)
            self.assertIn("http://erp.example.com:*/assets/frappe_assistant_core/js/", policy["script-src"])
            self.assertIn("http://erp.example.com:*/files/", policy["img-src"])
            self.assertIn("http://erp.example.com:*/assets/", policy["img-src"])
            self.assertIn("http://erp.example.com:*/assets/", policy["font-src"])

    def test_scripts_are_allowed_from_no_wider_path(self):
        added = [source for source in self.policy("erp.example.com")["script-src"] if "erp." in source]
        self.assertEqual(added, ["http://erp.example.com:*/assets/frappe_assistant_core/js/"])

    def test_a_host_header_cannot_add_to_the_policy(self):
        plain = self.policy("erp.example.com")
        for host in ("x; script-src *", "x script-src", "*", "x/y", "x,y"):
            # Production: Werkzeug before 3.1.7 gives the Host header as it was sent; later ones blank a
            # malformed one, so the request here is a stand-in that does not.
            frappe.local.request = frappe._dict(host=host)
            policy = _directives(spa_headers()["Content-Security-Policy"])
            self.assertEqual(policy.keys(), plain.keys(), host)
            self.assertFalse([source for source in policy["script-src"] if source.startswith("http:")], host)

    def test_the_chat_page_sends_the_policy(self):
        set_request(method="GET", path="/copilot", headers={"Host": "erp.example.com"})
        before = getattr(frappe.local, "response_headers", None)
        self.addCleanup(setattr, frappe.local, "response_headers", before)
        frappe.local.response_headers = Headers()
        apply_spa_headers()
        self.assertEqual(
            frappe.local.response_headers["Content-Security-Policy"], spa_headers()["Content-Security-Policy"]
        )
