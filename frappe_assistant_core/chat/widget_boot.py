# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""Tell the Desk where the built widget lives.

The widget is a Vite build with hashed file names, so its entry URL is only
known from the build manifest. Desk boot carries it to `widget_loader.js`.
A site whose frontend was never built gets no widget — never an error.
"""

import os

import frappe

from frappe_assistant_core.chat.vite_entry import read_entry

ASSET_BASE = "/assets/frappe_assistant_core/chat/widget-app/"
ENTRY_KEY = "src/widget/main.js"
MANIFEST_PATH = os.path.join(
    os.path.dirname(os.path.dirname(__file__)), "public", "chat", "widget-app", ".vite", "manifest.json"
)

# Boot runs on every Desk load; re-read only when a rebuild changed the file.
_cache: dict = {}


def widget_entry(manifest_path: str | None = None) -> dict | None:
    return read_entry(manifest_path or MANIFEST_PATH, ENTRY_KEY, ASSET_BASE, _cache)


def extend_bootinfo(bootinfo, manifest_path: str | None = None) -> None:
    # Frappe does not guard boot hooks: an exception here would break Desk for everyone.
    try:
        entry = widget_entry(manifest_path)
        if entry:
            bootinfo.fac_widget = entry
    except Exception:
        frappe.logger("frappe_assistant_core").warning("FAC widget boot info skipped", exc_info=True)
