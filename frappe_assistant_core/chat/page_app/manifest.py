# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""The web app manifest that makes one FAC Page an app of its own."""

import frappe

from frappe_assistant_core.chat.page_app.access import page_key

# The mockup kit's --mk-bg in each theme (public/css/mockup_kit.css).
BACKGROUND = {"light": "#ffffff", "dark": "#171717"}
# Home screens cut longer names.
SHORT_NAME_LENGTH = 12
MANIFEST_ICONS = (
    ("icon-192.png", "192x192", "any"),
    ("icon-512.png", "512x512", "any"),
    ("icon-maskable-512.png", "512x512", "maskable"),
)


def app_path(name: str) -> str:
    """The app's address, which is also its id and scope; the slash keeps it from claiming others."""
    return f"/fac-app/page/{name}/"


def keyed_path(name: str, key: str, file: str) -> str:
    return f"{app_path(name)}{key}/{file}"


def page_manifest(name: str, theme: str) -> dict:
    title, description = frappe.db.get_value("FAC Page", name, ["title", "description"])
    key = page_key(name)
    colour = BACKGROUND[theme]
    return {
        "id": app_path(name),
        "name": title,
        "short_name": title[:SHORT_NAME_LENGTH].rstrip(),
        "description": description or "",
        "start_url": app_path(name),
        "scope": app_path(name),
        "display": "standalone",
        "background_color": colour,
        "theme_color": colour,
        "icons": [
            {"src": keyed_path(name, key, file), "sizes": sizes, "type": "image/png", "purpose": purpose}
            for file, sizes, purpose in MANIFEST_ICONS
        ],
    }
