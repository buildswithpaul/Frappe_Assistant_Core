# Copyright (c) 2026, Clinton Paul and contributors
# For license information, please see license.txt
"""
Security headers for the Frappe Assistant Copilot SPA.

Applies CSP, X-Frame-Options, and Referrer-Policy to the ``/copilot`` SPA
routes only. Desk (``/app/*``) and API (``/api/method/*``) responses are
NOT touched — those surfaces have their own policies managed by Frappe.

The policy is intentionally conservative:
    - ``frame-ancestors 'self'`` and ``X-Frame-Options: SAMEORIGIN``
      mitigate clickjacking of the HITL approval UI.
    - ``Referrer-Policy: strict-origin-when-cross-origin`` prevents
      leaking query-string secrets (e.g. ``session_id``) to third parties.
    - ``script-src`` still allows ``'unsafe-inline'`` because the SPA
      hydrates via an inline ``<script>`` in ``copilot.html``. A follow-up
      must replace that with a nonce + tightened policy.

Headers are written to ``frappe.local.response_headers`` (a werkzeug
``Headers`` instance) which Frappe's request pipeline merges into the
final response in ``frappe/app.py``. This works transparently for both
cached and freshly-rendered pages.
"""

from __future__ import annotations

import re

import frappe

# Kept as a single-line string so HTTP middleware doesn't choke on newlines.
#
# Google Fonts is allow-listed in style-src / font-src because the SPA's
# theme.css imports Work Sans via @import from fonts.googleapis.com. Any
# follow-up that self-hosts the font file can tighten this back to 'self'.
#
# No gateway is allow-listed here any more. Payments are collected on FAC
# Cloud's own site — a gateway is onboarded against one declared website and
# this app runs on a different customer domain every time — so nothing here
# loads a checkout script or iframes a card form. Leaving the hosts listed
# would keep a door open that nothing walks through.
#
# The redirect out is a top-level navigation, which no directive here
# governs: `form-action` restricts form submissions, not `window.location`,
# and `navigate-to` is not set. Stripe keeps its frame hosts because the
# Customer Portal is still opened directly from billing settings.
#
# A FAC Page runs in a sandboxed frame (pageFrameDoc.js), which inherits this policy but has no
# origin of its own. Safari then matches nothing to 'self', so the paths that frame loads from are
# also named by host (_frame_sources).
_CSP_POLICY = (
    "default-src 'self'; "
    "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://js.stripe.com{frame_scripts}; "
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
    "img-src 'self' data: blob: https:{frame_images}; "
    "media-src 'self' https: blob:; "
    "font-src 'self' data: https://fonts.gstatic.com{frame_fonts}; "
    "connect-src 'self' wss: ws: https:; "
    "frame-src 'self' https://js.stripe.com https://hooks.stripe.com; "
    "frame-ancestors 'self'; "
    "base-uri 'self'; "
    "form-action 'self'"
)

# A host name or IP address with an optional port; anything else could add to the policy.
_HOST = re.compile(r"^([A-Za-z0-9.-]+|\[[0-9A-Fa-f:.]+\])(:\d+)?$")


def _frame_sources(*paths: str) -> str:
    """This site's ``paths`` as CSP sources, each with a leading space; empty without a usable host.

    ``http:`` also matches https, and any port, because a proxy may pass on neither correctly:
    bench's nginx config sends the Host header without its port.
    """
    request = getattr(frappe.local, "request", None)
    match = _HOST.match(request.host) if request else None
    return "".join(f" http://{match[1]}:*{path}" for path in paths) if match else ""


def spa_headers() -> dict[str, str]:
    """The SPA's security headers for the current request."""
    return {
        "X-Frame-Options": "SAMEORIGIN",
        "Content-Security-Policy": _CSP_POLICY.format(
            frame_scripts=_frame_sources("/assets/frappe_assistant_core/js/"),
            frame_images=_frame_sources("/files/", "/assets/"),
            frame_fonts=_frame_sources("/assets/"),
        ),
        "Referrer-Policy": "strict-origin-when-cross-origin",
    }


def apply_spa_headers() -> None:
    """Attach SPA security headers to the current response.

    Safe to call from any ``www/copilot/*.py::get_context``. Idempotent —
    re-calling overwrites with the same values. Silently no-ops when
    ``frappe.local.response_headers`` isn't set (e.g. in non-request
    contexts like unit tests) rather than breaking page rendering.
    """
    headers = getattr(frappe.local, "response_headers", None)
    if headers is None:
        return

    for name, value in spa_headers().items():
        # Headers.set() replaces any existing value for the name.
        headers.set(name, value)
