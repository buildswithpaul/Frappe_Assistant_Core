# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""A billing error is shown in FAC Cloud's own words, without its code.

FAC Cloud writes its 4xx messages for the person reading them ("The tax
invoice for AR-INV-2026-00343 isn't ready yet..."). The SDK's string form
puts a code in front ("[HTTP_417] ..."), and that code reached the screen.
"""

from frappe_assistant_core.chat.api._helpers import _user_message_for_ar_error
from frappe_assistant_core.chat.fac_cloud_client import ARAPIError
from frappe_assistant_core.tests.base_test import BaseAssistantTest

NOT_READY = "The tax invoice for AR-INV-2026-00343 isn't ready yet. We'll email it to you as soon as it is."


class TestBillingErrorMessages(BaseAssistantTest):
    def test_a_refusal_is_shown_without_its_code(self):
        message = _user_message_for_ar_error(ARAPIError(NOT_READY, status_code=417))

        self.assertEqual(message, NOT_READY)

    def test_a_refusal_with_no_words_still_says_something(self):
        message = _user_message_for_ar_error(ARAPIError("", status_code=400))

        self.assertEqual(message, "The billing service rejected the request.")


class TestInvoiceNotReadyYet(BaseAssistantTest):
    """FAC Cloud answers 417 when it has no PDF to give, and says why."""

    def _download(self, error):
        from unittest.mock import MagicMock, patch

        from frappe_assistant_core.chat.api.billing.invoices import download_invoice_pdf

        client = MagicMock()
        client.download_invoice_pdf.side_effect = error
        with patch("frappe_assistant_core.chat.fac_cloud_client.get_fac_cloud_client", return_value=client):
            return download_invoice_pdf("AR-INV-2026-00343")

    def test_a_pdf_not_ready_yet_is_said_in_fac_clouds_words(self):
        result = self._download(ARAPIError(NOT_READY, status_code=417))

        self.assertEqual(result, {"success": False, "not_ready": True, "error": NOT_READY})

    def test_an_invoice_that_will_never_exist_is_not_promised(self):
        # A payment held for refund is marked Paid and gets no tax invoice.
        never = "No tax invoice is issued for AR-INV-2026-00343: Held for refund."

        result = self._download(ARAPIError(never, status_code=417))

        self.assertEqual(result, {"success": False, "not_ready": True, "error": never})

    def test_any_other_refusal_keeps_its_own_words(self):
        result = self._download(
            ARAPIError("Invoice AR-INV-2026-00343 does not belong to you.", status_code=403)
        )

        self.assertEqual(
            result, {"success": False, "error": "Invoice AR-INV-2026-00343 does not belong to you."}
        )
