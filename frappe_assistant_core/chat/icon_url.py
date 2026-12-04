# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""Icons from AR made safe for the SPA to load."""

from urllib.parse import urlsplit

from frappe_assistant_core.chat.cloud_url import get_fac_cloud_url


def public_icon_url(icon: str | None) -> str | None:
    """An icon the SPA can load: AR's site-relative file path made absolute on the AR
    host, an absolute https URL kept, anything else (http, javascript:, data:) None."""
    icon = (icon or "").strip() if isinstance(icon, str) else ""
    if not icon:
        return None
    parts = urlsplit(icon)
    if parts.scheme or parts.netloc:
        return icon if parts.scheme == "https" and parts.netloc else None
    return f"{get_fac_cloud_url()}/{icon.lstrip('/')}"
