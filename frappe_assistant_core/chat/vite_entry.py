# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""Read a Vite build's manifest for its entry script and stylesheets.

A Vite build has hashed file names, so its entry URL is only known from the build manifest. A
site whose frontend was never built gets None, never an error.
"""

import json
import os


def _stylesheets(manifest: dict) -> list[str]:
    """Collect every stylesheet in first-seen order.

    With `cssCodeSplit: false` Vite emits the stylesheet as its own record
    (`"style.css": {"file": "assets/style.<hash>.css"}`); a split build lists
    them under each record's `css` array. Accept both, and skip anything that
    is not a string: a malformed manifest must never break the page that reads it.
    """
    css: list[str] = []
    for record in manifest.values():
        if not isinstance(record, dict):
            continue
        listed = record.get("css")
        found = [h for h in listed if isinstance(h, str)] if isinstance(listed, list) else []
        file = record.get("file")
        if isinstance(file, str) and file.endswith(".css"):
            found.append(file)
        for href in found:
            if href not in css:
                css.append(href)
    return css


def read_entry(manifest_path: str, entry_key: str, asset_base: str, cache: dict) -> dict | None:
    """``{"entry", "css"}`` as URLs under ``asset_base``, re-read only when the file changed."""
    try:
        mtime = os.path.getmtime(manifest_path)
    except OSError:
        return None
    cached = cache.get(manifest_path)
    if cached and cached[0] == mtime:
        return cached[1]
    try:
        # `manifest_path` is a module constant or a test fixture — never request data.
        with open(manifest_path) as fh:  # nosemgrep: frappe-security-file-traversal
            manifest = json.load(fh)
        entry = manifest[entry_key]["file"]
        if not isinstance(entry, str) or not entry:
            return None
        value = {"entry": asset_base + entry, "css": [asset_base + c for c in _stylesheets(manifest)]}
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        return None
    cache[manifest_path] = (mtime, value)
    return value
