# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""Serves a FAC Page as an installable app at /fac-app/page/<name>/app, and a FAC Page Group at
/fac-app/group/<name>/app.

The shell needs the session and the same access as opening the page (for a group, at least one of
its pages). The manifest and icons are
served by the page's key without a login (see access.py). Every refusal is the same 404, built here
rather than by Frappe's NotFoundPage, which caches a URL's 404 for every user: one refused viewer
would turn the app off for everyone.
"""

import os
import re
import urllib.parse

import frappe
from frappe import _
from frappe.utils import escape_html
from frappe.website.page_renderers.base_renderer import BaseRenderer
from werkzeug.utils import redirect
from werkzeug.wrappers import Response

from frappe_assistant_core.chat.api.settings import can_use_faco
from frappe_assistant_core.chat.page_app.access import (
    group_key,
    group_key_matches,
    group_pages,
    installable,
    key_matches,
    page_key,
)
from frappe_assistant_core.chat.page_app.icons import ICON_SIZES, icon_png
from frappe_assistant_core.chat.page_app.manifest import app_path, group_manifest, keyed_path, page_manifest
from frappe_assistant_core.chat.utils.security_headers import _SPA_HEADERS
from frappe_assistant_core.chat.vite_entry import read_entry

PAGE_APP_ENTRY_KEY = "src/pageApp/main.js"
PAGE_APP_ASSET_BASE = "/assets/frappe_assistant_core/chat/page-app/"
MANIFEST_PATH = os.path.join(
    os.path.dirname(os.path.dirname(os.path.dirname(__file__))),
    "public",
    "chat",
    "page-app",
    ".vite",
    "manifest.json",
)
TEMPLATE = "frappe_assistant_core/templates/fac_app/page.html"
MANIFEST_FILE = "manifest.webmanifest"

# /fac-app/<kind>/<name>, with or without a slash, /fac-app/<kind>/<name>/app or
# /fac-app/<kind>/<name>/<key>/<file>
_PATH = re.compile(
    r"^/fac-app/(?P<kind>page|group)/(?P<name>[^/]+)(?:/|/(?P<app>app)|/(?P<key>[0-9a-f]+)/(?P<file>[\w.-]+))?$"
)
_THEMES = {"Dark": "dark", "Light": "light", "Automatic": "automatic"}
_entry_cache: dict = {}


class FacPageAppRenderer(BaseRenderer):
    def can_render(self):
        request = getattr(frappe.local, "request", None)
        return bool(request) and bool(_PATH.match(request.path))

    def render(self):
        match = _PATH.match(frappe.local.request.path)
        kind, name = match["kind"], match["name"]
        if match["file"]:
            return _keyed_file(kind, name, match["key"], match["file"])
        address = app_path(name, kind)
        if not match["app"]:
            # Not to the slash form, which nginx sends back here; and not a 301, which phones cache.
            return redirect(address, 302)
        user = frappe.session.user
        if user == "Guest":
            return redirect("/login?redirect-to=" + urllib.parse.quote(address, safe=""), 302)
        if kind == "group":
            pages = group_pages(name, user)
            return _group_shell(name, user, pages) if pages else _refusal()
        if not installable(name, user):
            return _refusal()
        return _shell(name, user)


# kind -> (doctype, key check, manifest)
_KINDS = {
    "page": ("FAC Page", key_matches, page_manifest),
    "group": ("FAC Page Group", group_key_matches, group_manifest),
}


def _keyed_file(kind: str, name: str, key: str, file: str) -> Response:
    doctype, matches, manifest = _KINDS[kind]
    if not matches(name, key):
        return _refusal()
    if file == MANIFEST_FILE:
        theme = _viewer_theme(frappe.session.user)
        body = frappe.as_json(manifest(name, "light" if theme == "automatic" else theme))
        return Response(body, mimetype="application/manifest+json", headers={"Cache-Control": "no-store"})
    if file not in ICON_SIZES:
        return _refusal()
    size, maskable = ICON_SIZES[file]
    title = frappe.db.get_value(doctype, name, "title")
    # The key changes with the page, so an address always holds the same icon.
    return Response(
        icon_png(name, title, size, maskable),
        mimetype="image/png",
        headers={"Cache-Control": "public, max-age=86400"},
    )


def _shell(name: str, user: str) -> Response:
    boot = {
        "kind": "page",
        "name": name,
        "user": user,
        "theme": _viewer_theme(user),
        "desk_url": f"/app/fac-pages/{name}",
    }
    return _render("page", name, page_key(name), frappe.db.get_value("FAC Page", name, "title"), boot)


def _group_shell(name: str, user: str, pages: list[dict]) -> Response:
    # Only the pages this viewer can open: the others' names, titles and count never leave here.
    title = frappe.db.get_value("FAC Page Group", name, "title")
    boot = {
        "kind": "group",
        "name": name,
        "title": title,
        "user": user,
        "theme": _viewer_theme(user),
        "pages": pages,
        "can_chat": _can_chat(),
    }
    return _render("group", name, group_key(name), title, boot)


def _render(kind: str, name: str, key: str, title: str, boot: dict) -> Response:
    # TEMPLATE is this app's own file; only the values come from the record and the session.
    html = frappe.render_template(  # nosemgrep: frappe-ssti
        TEMPLATE,
        {
            "title": title,
            "manifest_url": keyed_path(name, key, MANIFEST_FILE, kind),
            "touch_icon_url": keyed_path(name, key, "apple-touch-icon.png", kind),
            "favicon_url": keyed_path(name, key, "icon-192.png", kind),
            "csrf_token": frappe.sessions.get_csrf_token(),
            # Inside a <script>: a "</" in a value must not end it.
            "boot_json": frappe.as_json(boot, indent=None).replace("</", "<\\/"),
            "assets": read_entry(MANIFEST_PATH, PAGE_APP_ENTRY_KEY, PAGE_APP_ASSET_BASE, _entry_cache),
            "not_built": _("This page app isn't built yet."),
            "open_in_desk": _("Open the page in Desk"),
        },
    )
    return Response(html, mimetype="text/html", headers={**_SPA_HEADERS, "Cache-Control": "no-store"})


def _can_chat() -> bool:
    """Whether the viewer may use FAC Chat, so the group app offers Ask FACO; never raises."""
    try:
        return bool(can_use_faco().get("can_use"))
    except Exception:
        return False


def _viewer_theme(user: str) -> str:
    if user == "Guest":
        return "light"
    return _THEMES.get(frappe.db.get_value("User", user, "desk_theme") or "Light", "light")


def _refusal() -> Response:
    # The same page for every refusal, so it reveals nothing; an installed app has no address
    # bar, so it offers the way back to the pages this viewer can open.
    message = escape_html(_("This page is no longer available to you."))
    link = escape_html(_("See your pages in Desk"))
    body = (
        '<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">'
        '<meta name="viewport" content="width=device-width, initial-scale=1.0">'
        f"<title>{message}</title></head>"
        '<body style="font-family:system-ui,sans-serif;text-align:center;padding:48px 16px">'
        f'<p>{message}</p><p><a href="/app/fac-pages">{link}</a></p></body></html>'
    )
    return Response(body, status=404, mimetype="text/html", headers={"Cache-Control": "no-store"})
