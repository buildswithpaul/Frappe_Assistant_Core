# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""This site's own logo, as an absolute URL the browser can load.

Resolved once on the server (boot data and the access gate) so the approval chip for the site's own
tools and the Connections page's "Main Frappe Site" row show the same mark.
"""

from __future__ import annotations

from urllib.parse import urlparse

import frappe

# Ships with Frappe v15 and v16.
FRAPPE_MARK = "/assets/frappe/images/frappe-framework-logo.svg"

_LOCAL_HOSTS = ("localhost", "127.")


def _absolute(path: str) -> str:
    """A site-relative path as an address.

    get_url builds http:// from a host_name that carries no scheme, so a public host name ("erp.example.com")
    is upgraded to https, which is what a site on the internet serves. localhost and 127.x stay http (a dev
    bench has no certificate), and an explicit scheme in host_name is the admin's choice and is left as is.
    """
    url = frappe.utils.get_url(path)
    host_name = frappe.conf.host_name or frappe.conf.hostname or ""
    if (
        url.startswith("http://")
        and host_name
        and "://" not in host_name
        and not host_name.startswith(_LOCAL_HOSTS)
    ):
        return "https://" + url[len("http://") :]
    return url


def _usable(value) -> str | None:
    """The logo as an address, or None when it is blank or not an https/site-relative value."""
    if not isinstance(value, str) or not value.strip():
        return None
    value = value.strip()
    if value.startswith("/") and not value.startswith("//"):
        return _absolute(value)
    parsed = urlparse(value)
    return value if parsed.scheme == "https" and parsed.netloc else None


def site_logo_url() -> str:
    """Navbar Settings logo, else Website Settings logo, else the Frappe mark."""
    for doctype in ("Navbar Settings", "Website Settings"):
        logo = _usable(frappe.db.get_single_value(doctype, "app_logo"))
        if logo:
            return logo
    return FRAPPE_MARK
