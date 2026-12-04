# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""Serves a FAC Page as an installable app at /fac-app/page/<name>/.

The shell needs the session and the same access as opening the page. The manifest and icons are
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

from frappe_assistant_core.chat.page_app.access import installable, key_matches, page_key
from frappe_assistant_core.chat.page_app.icons import ICON_SIZES, icon_png
from frappe_assistant_core.chat.page_app.manifest import app_path, keyed_path, page_manifest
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

# /fac-app/page/<name>, /fac-app/page/<name>/ or /fac-app/page/<name>/<key>/<file>
_PATH = re.compile(r"^/fac-app/page/(?P<name>[^/]+)(?:(?P<slash>/)|/(?P<key>[0-9a-f]+)/(?P<file>[\w.-]+))?$")
_THEMES = {"Dark": "dark", "Light": "light", "Automatic": "automatic"}
_entry_cache: dict = {}


class FacPageAppRenderer(BaseRenderer):
    def can_render(self):
        request = getattr(frappe.local, "request", None)
        return bool(request) and bool(_PATH.match(request.path))

    def render(self):
        match = _PATH.match(frappe.local.request.path)
        name = match["name"]
        if match["file"]:
            return _keyed_file(name, match["key"], match["file"])
        if not match["slash"]:
            return redirect(app_path(name), 301)
        user = frappe.session.user
        if user == "Guest":
            return redirect("/login?redirect-to=" + urllib.parse.quote(app_path(name), safe=""), 302)
        if not installable(name, user):
            return _refusal()
        return _shell(name, user)


def _keyed_file(name: str, key: str, file: str) -> Response:
    if not key_matches(name, key):
        return _refusal()
    if file == MANIFEST_FILE:
        theme = _viewer_theme(frappe.session.user)
        body = frappe.as_json(page_manifest(name, "light" if theme == "automatic" else theme))
        return Response(body, mimetype="application/manifest+json", headers={"Cache-Control": "no-store"})
    if file not in ICON_SIZES:
        return _refusal()
    size, maskable = ICON_SIZES[file]
    title = frappe.db.get_value("FAC Page", name, "title")
    # The key changes with the page, so an address always holds the same icon.
    return Response(
        icon_png(name, title, size, maskable),
        mimetype="image/png",
        headers={"Cache-Control": "public, max-age=86400"},
    )


def _shell(name: str, user: str) -> Response:
    key = page_key(name)
    boot = {
        "name": name,
        "user": user,
        "theme": _viewer_theme(user),
        "desk_url": f"/app/fac-pages/{name}",
    }
    # TEMPLATE is this app's own file; only the values come from the page and the session.
    html = frappe.render_template(  # nosemgrep: frappe-ssti
        TEMPLATE,
        {
            "title": frappe.db.get_value("FAC Page", name, "title"),
            "manifest_url": keyed_path(name, key, MANIFEST_FILE),
            "touch_icon_url": keyed_path(name, key, "apple-touch-icon.png"),
            "favicon_url": keyed_path(name, key, "icon-192.png"),
            "csrf_token": frappe.sessions.get_csrf_token(),
            # Inside a <script>: a "</" in a value must not end it.
            "boot_json": frappe.as_json(boot, indent=None).replace("</", "<\\/"),
            "assets": read_entry(MANIFEST_PATH, PAGE_APP_ENTRY_KEY, PAGE_APP_ASSET_BASE, _entry_cache),
            "not_built": _("This page app isn't built yet."),
            "open_in_desk": _("Open the page in Desk"),
        },
    )
    return Response(html, mimetype="text/html", headers={**_SPA_HEADERS, "Cache-Control": "no-store"})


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
