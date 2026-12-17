# Frappe Assistant Core - Invoice Streaming API
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""GST invoice PDF download endpoint (proxies bytes from AR via SDK)."""

from __future__ import annotations

import frappe
from frappe import _

from .._helpers import (
    ARBillingUnavailableError,
    _billing_unavailable_response,
    _log,
    _require_system_manager,
    _safe_error,
)
from frappe_assistant_core.chat.fac_cloud_client import ARAPIError, ARError


def _invoice_not_ready_message() -> str:
    return _(
        "Almost there. Your invoice is being prepared, and we'll email it to you "
        "as soon as it's ready."
    )


@frappe.whitelist(methods=["GET"])
def download_invoice_pdf(ar_invoice_name: str):
    """Stream the GST invoice PDF for an AR Invoice to the browser.

    The SPA calls this via `window.open(...)` — the session cookie is
    already attached (same-origin), so this endpoint just proxies the
    SDK call and hands the bytes to Frappe's file-download response
    shape. The AR backend enforces tenant ownership before returning.
    """
    _require_system_manager()

    try:
        from frappe_assistant_core.chat.fac_cloud_client import get_fac_cloud_client

        client = get_fac_cloud_client()
        if not client:
            return {"success": False, "error": _("This site isn't registered with FAC Cloud.")}

        content_bytes, content_type, filename = client.download_invoice_pdf(ar_invoice_name)

        frappe.local.response.filename = filename or f"{ar_invoice_name}.pdf"
        frappe.local.response.filecontent = content_bytes
        frappe.local.response.type = "download"
    except ARBillingUnavailableError:
        return _billing_unavailable_response()
    except ARAPIError as e:
        # FAC Cloud answers 417 when a paid invoice has no tax invoice PDF yet
        # (its books posting still on the way). That is normal, not a failure:
        # say so kindly. The customer clicked that row, so no invoice number.
        if getattr(e, "status_code", None) == 417:
            return {"success": False, "not_ready": True, "error": _invoice_not_ready_message()}
        _log(
            title="FACO Billing Error",
            message=f"AR error downloading invoice PDF {ar_invoice_name}: {e}",
        )
        return {"success": False, "error": _safe_error(e, "FACO Billing Error")}
    except ARError as e:
        _log(
            title="FACO Billing Error",
            message=f"AR error downloading invoice PDF {ar_invoice_name}: {e}",
        )
        return {"success": False, "error": _safe_error(e, "FACO Billing Error")}
    except Exception as e:
        _log(
            title="FACO Billing Error",
            message=f"Error downloading invoice PDF {ar_invoice_name}: {e!s}",
        )
        return {"success": False, "error": _safe_error(e, "FACO Billing Error")}
