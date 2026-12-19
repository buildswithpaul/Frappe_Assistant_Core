# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""Tests for connect_fac_mcp_server self-provisioning gate.

A FACO member (Active/Pending AR Tenant User) may self-provision their MCP
server; a non-member is blocked even if they hold System Manager, since the
seat — not the Frappe role — is what authorizes use.
"""

from unittest.mock import create_autospec, patch

import frappe

from frappe_assistant_core.tests.base_test import BaseAssistantTest


class TestConnectMcpMembership(BaseAssistantTest):
    def setUp(self):
        super().setUp()
        frappe.set_user("Administrator")

    def _make_user(self, email, roles=None):
        if not frappe.db.exists("User", email):
            u = frappe.get_doc(
                {
                    "doctype": "User",
                    "email": email,
                    "first_name": "Connect",
                    "enabled": 1,
                    "send_welcome_email": 0,
                }
            )
            u.insert(ignore_permissions=True)
        u = frappe.get_doc("User", email)
        u.set("roles", [])
        for r in roles or []:
            u.append("roles", {"role": r})
        u.save(ignore_permissions=True)
        return email

    def test_member_can_self_provision(self):
        email = self._make_user("connect_member@example.com", roles=["Purchase Manager"])
        frappe.set_user(email)
        from frappe_assistant_core.chat.api.auth import connect_fac_mcp_server

        try:
            with patch(
                "frappe_assistant_core.chat.api.settings.access._is_faco_member",
                return_value=True,
            ), patch(
                "frappe_assistant_core.chat.api.auth._register_user_with_ar",
                return_value={"success": True, "user_id": email},
            ) as mock_reg:
                result = connect_fac_mcp_server()
        finally:
            frappe.set_user("Administrator")

        self.assertTrue(result.get("success"), f"member should self-provision, got {result}")
        mock_reg.assert_called_once()

    def test_non_member_blocked(self):
        """Even a System Manager who is not a member is blocked — the seat, not
        the role, authorizes self-provisioning."""
        email = self._make_user("connect_outsider@example.com", roles=["System Manager"])
        frappe.set_user(email)
        from frappe_assistant_core.chat.api.auth import connect_fac_mcp_server

        try:
            with patch(
                "frappe_assistant_core.chat.api.settings.access._is_faco_member",
                return_value=False,
            ), patch(
                "frappe_assistant_core.chat.api.auth._is_tenant_owner",
                return_value=False,
            ), patch(
                "frappe_assistant_core.chat.api.auth._register_user_with_ar",
            ) as mock_reg:
                with self.assertRaises(frappe.PermissionError):
                    connect_fac_mcp_server()
                mock_reg.assert_not_called()
        finally:
            frappe.set_user("Administrator")

    def test_owner_can_self_provision_without_seat(self):
        """The tenant owner may self-provision even before any AR Tenant User
        seat exists — breaking the chicken-and-egg where membership is created
        by the very call the guard would block."""
        email = self._make_user("connect_owner@example.com", roles=["System Manager"])
        frappe.set_user(email)
        from frappe_assistant_core.chat.api.auth import connect_fac_mcp_server

        try:
            with patch(
                "frappe_assistant_core.chat.api.settings.access._is_faco_member",
                return_value=False,
            ), patch(
                "frappe_assistant_core.chat.api.auth._is_tenant_owner",
                return_value=True,
            ), patch(
                "frappe_assistant_core.chat.api.auth._register_user_with_ar",
                return_value={"success": True, "user_id": email},
            ) as mock_reg:
                result = connect_fac_mcp_server()
        finally:
            frappe.set_user("Administrator")

        self.assertTrue(result.get("success"), f"owner should self-provision, got {result}")
        mock_reg.assert_called_once()

    def _seating_cloud(self, email, before=None):
        """FAC Cloud that answers `before` for `email` (no seat by default) until it is
        registered, then Active."""
        from contextlib import ExitStack

        from frappe_assistant_core.chat.api.settings.access import forget_membership
        from frappe_assistant_core.chat.fac_cloud_client import AssistantRuntimeClient

        forget_membership(email)
        self.addCleanup(forget_membership, email)
        seated = dict(before or {"user_exists": False})
        client = create_autospec(AssistantRuntimeClient, instance=True)
        client.get_user_auth_status.side_effect = lambda **_kw: dict(seated)

        def register_user(**kwargs):
            seated.update(user_exists=True, user_status="Active")
            return {"user_id": kwargs["user_id"]}

        client.register_user.side_effect = register_user
        client.add_user_mcp_server.return_value = {"success": True}
        tokens = dict.fromkeys(("client_id", "client_secret", "access_token", "refresh_token"), "x")
        stack = ExitStack()
        for target, kwargs in (
            ("frappe_assistant_core.chat.fac_cloud_client.get_fac_cloud_client", {"return_value": client}),
            ("frappe_assistant_core.chat.api.auth.get_fac_cloud_client", {"return_value": client}),
            ("frappe_assistant_core.chat.ar_breaker.is_open", {"return_value": False}),
            # The user's Enable Assistant Access, which an admin ticks before they are seated.
            ("frappe_assistant_core.chat.api.auth._require_assistant_enabled", {}),
            ("frappe_assistant_core.chat.api.auth._get_or_create_ar_oauth_client", {}),
            (
                "frappe_assistant_core.chat.api.auth._generate_oauth_tokens_for_user",
                {"return_value": {**tokens, "expires_in": 3600}},
            ),
        ):
            stack.enter_context(patch(target, **kwargs))
        return stack

    def test_the_owner_is_a_member_as_soon_as_they_connect(self):
        """The gate caches AR's "no seat" for the owner, then connecting seats them: what they do
        next (adding a connection) must not be refused for the rest of that minute."""
        from frappe_assistant_core.chat.api.auth import connect_fac_mcp_server
        from frappe_assistant_core.chat.api.settings.access import _is_faco_member

        email = self._make_user("connect_owner_seat@example.com", roles=["System Manager"])
        frappe.set_user(email)
        try:
            with self._seating_cloud(email), patch(
                "frappe_assistant_core.chat.api.auth._is_tenant_owner", return_value=True
            ):
                self.assertFalse(_is_faco_member(email))
                self.assertTrue(connect_fac_mcp_server()["success"])
                self.assertTrue(_is_faco_member(email))
        finally:
            frappe.set_user("Administrator")

    def test_a_user_an_admin_adds_is_a_member_at_once(self):
        from frappe_assistant_core.chat.api.settings.access import _is_faco_member
        from frappe_assistant_core.chat.api.users import add_user

        email = self._make_user("connect_added_seat@example.com", roles=["Sales User"])
        with self._seating_cloud(email):
            # The user opened FAC before the admin added them, and was told no.
            self.assertFalse(_is_faco_member(email))
            self.assertTrue(add_user(email)["success"])
            self.assertTrue(_is_faco_member(email))

    def test_a_recovered_user_is_a_member_at_once(self):
        from frappe_assistant_core.chat.api.auth import _do_user_recovery
        from frappe_assistant_core.chat.api.settings.access import _is_faco_member

        email = self._make_user("connect_recovered_seat@example.com", roles=["Sales User"])
        # A seat AR suspended, which recovery's register_user reactivates.
        with self._seating_cloud(email, before={"user_exists": True, "user_status": "Suspended"}):
            from frappe_assistant_core.chat.fac_cloud_client import get_fac_cloud_client

            self.assertFalse(_is_faco_member(email))
            _do_user_recovery(get_fac_cloud_client(), email)
            self.assertTrue(_is_faco_member(email))
