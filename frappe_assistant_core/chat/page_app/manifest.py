# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""The web app manifest that makes a FAC Page, or a FAC Page Group, an app of its own."""

import frappe

from frappe_assistant_core.chat.page_app.access import group_key, page_key

# The mockup kit's --mk-bg in each theme (public/css/mockup_kit.css).
BACKGROUND = {"light": "#ffffff", "dark": "#171717"}
# Home screens cut longer names.
SHORT_NAME_LENGTH = 12
MANIFEST_ICONS = (
    ("icon-192.png", "192x192", "any"),
    ("icon-512.png", "512x512", "any"),
    ("icon-maskable-512.png", "512x512", "maskable"),
)


def app_path(name: str, kind: str = "page") -> str:
    """The app's address, which is also its id and scope; the slash keeps it from claiming others."""
    return f"/fac-app/{kind}/{name}/"


def keyed_path(name: str, key: str, file: str, kind: str = "page") -> str:
    return f"{app_path(name, kind)}{key}/{file}"


def short_name(title: str) -> str:
    """The title's leading whole words that fit a home screen; a first word too long is cut."""
    if len(title) <= SHORT_NAME_LENGTH:
        return title
    words = title[: SHORT_NAME_LENGTH + 1].rsplit(" ", 1)
    return words[0].rstrip() if len(words) > 1 else title[:SHORT_NAME_LENGTH]


def page_manifest(name: str, theme: str) -> dict:
    title, description = frappe.db.get_value("FAC Page", name, ["title", "description"])
    return {**_manifest(name, "page", title, page_key(name), theme), "description": description or ""}


def group_manifest(name: str, theme: str) -> dict:
    # No description: every viewer would read it, and it could name pages some of them cannot open.
    title = frappe.db.get_value("FAC Page Group", name, "title")
    return _manifest(name, "group", title, group_key(name), theme)


def _manifest(name: str, kind: str, title: str, key: str, theme: str) -> dict:
    address = app_path(name, kind)
    colour = BACKGROUND[theme]
    return {
        "id": address,
        "name": title,
        "short_name": short_name(title),
        "start_url": address,
        "scope": address,
        "display": "standalone",
        "background_color": colour,
        "theme_color": colour,
        "icons": [
            {
                "src": keyed_path(name, key, file, kind),
                "sizes": sizes,
                "type": "image/png",
                "purpose": purpose,
            }
            for file, sizes, purpose in MANIFEST_ICONS
        ],
    }
