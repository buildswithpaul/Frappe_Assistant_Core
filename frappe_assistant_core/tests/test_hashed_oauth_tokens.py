# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""Bearer tokens keep working on a Frappe that stores them hashed.

Frappe 17 (frappe/frappe#40762) saves the SHA-256 of access and refresh tokens, and backports to
15 and 16 are open. On a release without it, ``tokens_stored_hashed`` makes Frappe store rows the
same way, so every FAC lookup is exercised against a hashed row on any branch.
"""

from contextlib import contextmanager
from unittest.mock import patch

import frappe
from frappe.integrations.doctype.oauth_bearer_token import oauth_bearer_token
from frappe.utils import set_request
from frappe.utils.data import sha256_hash

from frappe_assistant_core.api.fac_endpoint import _authenticate_mcp_request
from frappe_assistant_core.chat.api._mobile_sessions import MOBILE_APP_NAME, mobile_client_of_request
from frappe_assistant_core.tests.base_test import BaseAssistantTest
from frappe_assistant_core.tests.test_fac_cloud_only_tools import (
    MCP_PATH,
    _make_oauth_client,
    _mint,
)
from frappe_assistant_core.utils.mcp_caller import (
    FAC_CLOUD_OAUTH_CLIENT_ID,
    forget_fac_cloud_caller,
    request_is_from_fac_cloud,
)


@contextmanager
def tokens_stored_hashed():
    """Store bearer tokens as Frappe with #40762 does. Does nothing where Frappe already does."""
    if hasattr(oauth_bearer_token, "get_oauth_token_hash"):
        yield
        return

    def get_oauth_token_hash(token):
        return sha256_hash(token) if token else None

    def before_insert(doc):
        doc.access_token = get_oauth_token_hash(doc.access_token)
        doc.refresh_token = get_oauth_token_hash(doc.refresh_token)

    with (
        patch.object(oauth_bearer_token, "get_oauth_token_hash", get_oauth_token_hash, create=True),
        patch.object(oauth_bearer_token.OAuthBearerToken, "before_insert", before_insert, create=True),
    ):
        yield


class TestHashedOAuthTokens(BaseAssistantTest):
    def setUp(self):
        super().setUp()
        hashed = tokens_stored_hashed()
        hashed.__enter__()
        self.addCleanup(hashed.__exit__, None, None, None)

        self.user = self.make_throwaway_user("hashed-token")
        self.client = _make_oauth_client(f"hashed-{frappe.generate_hash(length=8)}")
        self.addCleanup(setattr, frappe.local, "request", getattr(frappe.local, "request", None))
        self.addCleanup(frappe.set_user, frappe.session.user)
        self.addCleanup(forget_fac_cloud_caller)

    def _present(self, token: str, as_user: str) -> None:
        set_request(method="POST", path=MCP_PATH, headers={"Authorization": f"Bearer {token}"})
        forget_fac_cloud_caller()
        frappe.set_user(as_user)

    def _stored_token(self, user: str) -> str:
        return frappe.db.get_value("OAuth Bearer Token", {"user": user}, "access_token")

    def test_the_row_holds_the_hash_and_not_the_token(self):
        token = _mint(self.user, self.client)
        self.assertEqual(self._stored_token(self.user), sha256_hash(token))

    def test_the_mcp_endpoint_accepts_the_token(self):
        self._present(_mint(self.user, self.client), as_user="Guest")
        self.assertEqual(_authenticate_mcp_request(), self.user)

    def test_the_stored_hash_is_not_a_token(self):
        _mint(self.user, self.client)
        self._present(self._stored_token(self.user), as_user="Guest")
        self.assertEqual(_authenticate_mcp_request().status_code, 401)

    def test_fac_cloud_is_recognised(self):
        if not frappe.db.exists("OAuth Client", FAC_CLOUD_OAUTH_CLIENT_ID):
            _make_oauth_client(FAC_CLOUD_OAUTH_CLIENT_ID)
        self._present(_mint(self.user, FAC_CLOUD_OAUTH_CLIENT_ID), as_user=self.user)
        self.assertTrue(request_is_from_fac_cloud())

    def test_the_mobile_client_is_recognised(self):
        frappe.db.set_value("OAuth Client", self.client, "app_name", MOBILE_APP_NAME)
        self._present(_mint(self.user, self.client), as_user=self.user)
        self.assertEqual(mobile_client_of_request(), self.client)
