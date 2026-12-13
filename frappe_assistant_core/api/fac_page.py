# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
#
# This program is free software: you can redistribute it and/or modify
# it under the terms of the GNU Affero General Public License as published by
# the Free Software Foundation, either version 3 of the License, or
# (at your option) any later version.
#
# This program is distributed in the hope that it will be useful,
# but WITHOUT ANY WARRANTY; without even the implied warranty of
# MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
# GNU Affero General Public License for more details.
#
# You should have received a copy of the GNU Affero General Public License
# along with this program.  If not, see <https://www.gnu.org/licenses/>.

"""Read endpoint for FAC Page records, shown by the ``fac-pages`` Desk page."""

import inspect
import re

import frappe
import tinycss2
from bs4 import BeautifulSoup
from frappe import _
from frappe.utils.html_utils import sanitize_html
from tinycss2.serializer import serialize_identifier

from frappe_assistant_core.assistant_core.doctype.fac_page.fac_page import (
    SHARED,
    SYSTEM_MANAGER,
    is_system_manager,
)
from frappe_assistant_core.core.field_access import withheld_from_assistant
from frappe_assistant_core.core.security_config import get_user_primary_role
from frappe_assistant_core.marketplace.hashing import CONTENT_FIELDS, content_hash
from frappe_assistant_core.marketplace.local_copy import original_update
from frappe_assistant_core.marketplace.read_scope import read_scope_problems
from frappe_assistant_core.marketplace.usage import record_use
from frappe_assistant_core.utils.page_access import access_notice_lines, page_access_gaps

_OPEN, _NOT_FOUND, _NOT_ALLOWED = "open", "not found", "not allowed"
# A page installed from a marketplace pack; any other origin is a page written on this site.
MARKETPLACE = "Marketplace"

# Tags that act on the whole document (a refresh, a stylesheet), or that could draw a fake
# prompt posting to another server, rather than showing the page.
DRAFT_DISALLOWED_TAGS = [
    "meta",
    "link",
    "html",
    "head",
    "body",
    "form",
    "input",
    "button",
    "select",
    "textarea",
]

# sanitize_html keeps only Frappe's allowlisted tags and attributes, and only safe URL schemes
# (no javascript: or data:). A personal page keeps its form controls, which its own script may
# wire, but also loses these allowlisted tags: ones that act on the whole document, and SVG
# animation, which can set an attribute to a javascript: URL after the page is sanitised.
PERSONAL_DISALLOWED_TAGS = [
    "script",
    "iframe",
    "object",
    "embed",
    "meta",
    "link",
    "base",
    "html",
    "head",
    "body",
    "animate",
    "animateColor",
    "animateMotion",
    "animateTransform",
    "set",
]

# A personal page's stylesheet restyles its own page but reaches no other server: an @import or a
# remote url() could load a stylesheet or leak what the page shows, and image-set() and the like
# fetch a plain string. Only /files/ and /assets/ urls stay, which load from this site.
_ALLOWED_AT_RULES = {"media", "supports", "keyframes", "font-face"}
# Functions that fetch their string arguments as urls.
_FETCHING_FUNCTIONS = {"image-set", "-webkit-image-set", "src", "image", "cross-fade", "element"}
# Old ways to run code from CSS.
_CODE_PROPERTIES = {"behavior", "-moz-binding"}
_CODE_FUNCTIONS = {"expression"}
_SAME_ORIGIN_URL = re.compile(r"^/(?:files|assets)/")
# A preview shows a page's static html; fewer elements than this means its script builds it.
PREVIEW_MIN_ELEMENTS = 3
# The Pages list carries every page's preview at once, so a page whose cleaned html or style is
# larger shows its initial instead.
MAX_PREVIEW_HTML = 30_000
MAX_PREVIEW_STYLE = 10_000
# The most reports one report_access call checks: a page shows a handful, never dozens.
MAX_REPORT_ACCESS_NAMES = 20


class _UnsafeStyle(Exception):
    """The stylesheet could not be read as a browser reads it, so none of it is served."""


@frappe.whitelist(methods=["GET"])
def get_page(slug: str) -> dict:
    """Return a FAC Page for the session user to render, if they may open it.

    ``slug`` is the record name, which for a personal page is not its slug. A personal page opens
    only for its owner, and reads as missing for everyone else, System Managers included. A shared
    page's access is decided here from its ``published`` flag and ``roles`` table rather than by
    DocType permission. A shared draft is served without its script and with sanitised html: it is
    dormant, so previewing it must run no code until it is published (publishing goes through an
    approval card). The host page renders a draft in a sandboxed iframe whose CSP blocks scripts
    and fetches; this is defence in depth.
    """
    user = frappe.session.user
    if user == "Guest":
        frappe.throw(_("Log in to view this page."), frappe.PermissionError)

    access = _page_access(slug, user)
    # A page the user may not see at all reads as missing, so the response does not reveal it.
    if access == _NOT_FOUND:
        frappe.throw(_("This page does not exist."), frappe.DoesNotExistError)
    if access == _NOT_ALLOWED:
        frappe.throw(_("You are not allowed to view this page."), frappe.PermissionError)

    # Access was decided above; a shared page's reader cannot read the DocType itself.
    page = frappe.get_doc("FAC Page", slug)
    draft = page.visibility == SHARED and not page.published
    served = serve_page(page, draft=draft)
    # A draft is a preview, not a use; a refused page never gets here, serve_page throws.
    if not draft:
        record_use("page_open", "FAC Page", page.name)
    return served


def serve_page(page, draft: bool) -> dict:
    """What the session user's browser gets to render ``page``; a draft comes without its script.

    A marketplace page is served only as its pack shipped it, while the pack is installed and not
    blocked, and with the manifest its admin approved at install, which its frame enforces.
    """
    user = frappe.session.user
    marketplace = page.origin == MARKETPLACE
    refusal = _pack_refusal(page) if marketplace else None
    if refusal:
        frappe.throw(refusal, frappe.PermissionError)
    served = {
        "title": page.title,
        "html": _served_html(page.html, draft, page.visibility, page.origin),
        "script": "" if draft else page.script,
        "style": _served_style(page.style, page.visibility, page.origin),
        "draft": draft,
        "visibility": page.visibility,
        # Only a local Shared page runs in Desk's own window; every other page runs in the frame.
        "runs_in": "realm" if page.visibility == SHARED and not marketplace else "frame",
        "owner_is_me": page.owner == user,
        "format_settings": page_format_settings(),
        # FACO's screenshot of the page asks first only when the page has shown one of these.
        "withheld": withheld_from_assistant(get_user_primary_role(user)),
    }
    if marketplace:
        served["manifest"] = frappe.parse_json(page.manifest)
    # Only a System Manager can share or publish a page, so only they are told who cannot see it.
    if "System Manager" in frappe.get_roles(user):
        warnings = page_access_warnings(page)
        if warnings:
            served["access_warnings"] = warnings
    return served


def _pack_refusal(page) -> str | None:
    """Why a marketplace page may not be served, or None.

    It is refused when changed since its pack installed it (the marketplace lock stops edits through
    the document, not a direct database write), when its manifest is not one, when its pack is gone
    or blocked, or when a declared name now reaches data no page may read.
    """
    try:
        manifest = frappe.parse_json(page.manifest) if page.manifest else None
    except ValueError:
        # MariaDB's JSON column refuses invalid JSON; another database may not, and one bad row
        # must not break the Pages list.
        return _("This page's manifest is not valid, so the page is not shown.")
    shipped = {field: page.get(field) for field in CONTENT_FIELDS["FAC Page"]}
    if content_hash("FAC Page", {**shipped, "manifest": manifest}) != page.content_hash:
        return _("This page was changed outside its marketplace pack and is not shown.")
    # The frame enforces a manifest only when it is one; anything else would run the page unchecked.
    if not isinstance(manifest, dict):
        return _("This page's manifest is not valid, so the page is not shown.")
    installed = page.marketplace_pack and frappe.db.get_value(
        "FAC Installed Pack", page.marketplace_pack, ["status", "repo", "pack_id"], as_dict=True
    )
    if not installed:
        return _("This page's marketplace pack is no longer installed, so the page is not shown.")
    if installed.status == "Blocked":
        reason = frappe.db.get_value(
            "FAC Marketplace Pack", {"repo": installed.repo, "pack_id": installed.pack_id}, "block_reason"
        )
        return (
            _("This page's pack was blocked: {0}").format(reason)
            if reason
            else _("This page's pack was blocked.")
        )
    problems = read_scope_problems(manifest)
    if problems:
        return _("This page's reads reach data no page may read, so it is not shown: {0}").format(
            " ".join(problems)
        )
    return None


def page_access_warnings(page) -> list[str]:
    """Who a live shared page's roles cannot show all of it to, one line per role."""
    gaps = page_access_gaps(page)
    return access_notice_lines(gaps) if gaps else []


# The site defaults Desk's frappe.format reads from frappe.boot.sysdefaults to show a number, an
# amount or a date (frappe/public/js/frappe/form/formatters.js and utils/number_format.js).
_FORMAT_DEFAULTS = (
    "number_format",
    "currency",
    "currency_precision",
    "float_precision",
    "date_format",
    "time_format",
    "hide_currency_symbol",
    "rounding_method",
    "use_number_format_from_currency",
)
# The fields of each enabled Currency that Desk boots as ":Currency" docs (frappe/boot.py
# load_currency_docs) and the formatter reads.
_CURRENCY_FIELDS = ("symbol", "symbol_on_right", "number_format", "fraction_units")


def page_format_settings() -> dict:
    """The site's settings for showing numbers, amounts and dates, for a page's ``frappe.format``.

    Outside Desk a page's script gets a stand-in ``frappe`` whose ``format`` shows what Desk's
    shows, from these. Only the site's own defaults are read, never a user's: Desk merges a user's
    defaults over the site's, which a page leaves out. Every Desk user boots with the enabled
    currencies, so they are read without a permission check, as Desk reads them.
    """
    defaults = frappe.defaults.get_defaults_for()
    settings = {}
    for key in _FORMAT_DEFAULTS:
        value = defaults.get(key)
        # A key set more than once reads as a list; Desk takes the first.
        settings[key] = value[0] if isinstance(value, list | tuple) else value
    currencies = frappe.get_all("Currency", filters={"enabled": 1}, fields=["name", *_CURRENCY_FIELDS])
    settings["currencies"] = {
        currency.name: {field: currency.get(field) for field in _CURRENCY_FIELDS} for currency in currencies
    }
    return settings


def _roles_by_page(names: list[str]) -> dict[str, list[str]]:
    """The role names each shared page is shared with, sorted, read in one query."""
    if not names:
        return {}
    rows = frappe.get_all(
        "FAC Page Role",
        filters={"parent": ["in", names], "parenttype": "FAC Page"},
        fields=["parent", "role"],
    )
    roles: dict[str, list[str]] = {}
    for row in rows:
        roles.setdefault(row.parent, []).append(row.role)
    return {name: sorted(page_roles) for name, page_roles in roles.items()}


@frappe.whitelist(methods=["GET"])
def list_pages() -> list[dict]:
    """The FAC Pages the session user may open, for the Pages menu.

    The user's own personal pages come first, then shared pages, each newest first. Every page is
    kept only if ``_page_access`` opens it and, for a marketplace page, ``_pack_refusal`` finds
    nothing: the rules ``get_page`` applies, so the menu never lists a page that would then refuse
    to open. A shared draft is listed for System Managers only. A shared page also carries the
    ``roles`` it is shared with, sorted; a personal page has none.
    """
    user = frappe.session.user
    if user == "Guest":
        frappe.throw(_("Log in to view this page."), frappe.PermissionError)

    # Other users' personal pages are never read: only shared pages and the user's own match.
    records = frappe.get_all(
        "FAC Page",
        or_filters={"visibility": SHARED, "owner": user},
        fields=[
            "name",
            "title",
            "description",
            "visibility",
            "published",
            "owner",
            "modified",
            "origin",
        ],
        order_by="modified desc",
    )
    opened = [record for record in records if _page_access(record.name, user) == _OPEN]
    # Only the pages the user may open have their markup read.
    names = [record.name for record in opened]
    fields = [
        "name",
        *CONTENT_FIELDS["FAC Page"],
        "content_hash",
        "marketplace_pack",
        "copied_from",
        "copied_from_hash",
        "copied_from_commit",
    ]
    markup = {
        row.name: row
        for row in (
            frappe.get_all("FAC Page", filters={"name": ["in", names]}, fields=fields) if names else []
        )
    }
    opened = [
        record
        for record in opened
        if record.origin != MARKETPLACE or not _pack_refusal(markup.get(record.name) or frappe._dict())
    ]
    roles_by_page = _roles_by_page([record.name for record in opened if record.visibility == SHARED])
    manager = is_system_manager(user)
    pages = []
    for record in opened:
        shared = record.visibility == SHARED
        page_markup = markup.get(record.name) or frappe._dict()
        preview_html, preview_style = _preview(
            page_markup.html, page_markup.style, record.visibility, record.origin
        )
        pages.append(
            {
                "name": record.name,
                "title": record.title,
                "description": record.description,
                "visibility": record.visibility,
                "origin": record.origin,
                "draft": shared and not record.published,
                "owner_is_me": record.owner == user,
                "modified": str(record.modified),
                "roles": roles_by_page.get(record.name, []),
                # What the menu offers; the controller and DocType permissions still decide.
                "can_manage": manager if shared else record.owner == user,
                "can_share": not shared and manager,
                "preview_html": preview_html,
                "preview_style": preview_style,
                "original_updated": bool(original_update("FAC Page", page_markup)),
            }
        )
    # Stable sort keeps each group newest first.
    return sorted(pages, key=lambda page: page["visibility"] == SHARED)


_SERVER_SCRIPT_API_NAME = re.compile(r"[A-Za-z0-9_]+")


@frappe.whitelist(methods=["GET"])
def is_page_api_method(method: str) -> bool:
    """Whether ``method`` is a Server Script API method that a call by that name reaches.

    A personal page may be allowed to call such a method again without asking. Frappe resolves a
    call through ``override_whitelisted_methods`` before it looks for a Server Script
    (frappe/handler.py execute_cmd), so a remapped name is not one. Logged-in users only: the
    answer names nothing a user could not already call.
    """
    if frappe.session.user == "Guest":
        frappe.throw(_("Log in to view this page."), frappe.PermissionError)
    if not isinstance(method, str) or not _SERVER_SCRIPT_API_NAME.fullmatch(method):
        return False
    if frappe.get_hooks("override_whitelisted_methods", {}).get(method):
        return False
    from frappe.core.doctype.server_script.server_script_utils import get_server_script_map

    return method in get_server_script_map().get("_api", {})


@frappe.whitelist(methods=["GET"])
def report_access(reports: list | str) -> dict[str, bool]:
    """Which of ``reports`` the session user may run, as Desk decides when it opens one.

    A page asks before it runs a report: in Desk a refused run opens the "Not permitted" dialog
    and leaves the page. The answer names only reports, never their data.
    """
    if frappe.session.user == "Guest":
        frappe.throw(_("Log in to view this page."), frappe.PermissionError)
    names = frappe.parse_json(reports) if isinstance(reports, str) else reports
    if not isinstance(names, list) or not all(isinstance(name, str) for name in names):
        frappe.throw(_("Send the report names as a list."), frappe.ValidationError)
    if len(names) > MAX_REPORT_ACCESS_NAMES:
        frappe.throw(
            _("A page can check at most {0} reports at once.").format(MAX_REPORT_ACCESS_NAMES),
            frappe.ValidationError,
        )
    from frappe_assistant_core.plugins.core.tools.report_access import can_run_report

    return {name: can_run_report(name) for name in dict.fromkeys(names)}


@frappe.whitelist(methods=["GET"])
def my_roles() -> list[str]:
    """The session user's own roles, so a page shows Edit only to a unit's team.

    A user cannot read the roles on their own User record, and a doctype permission cannot say
    which unit's record they may change. The page's Server Script still decides every save.
    """
    if frappe.session.user == "Guest":
        frappe.throw(_("Log in to view this page."), frappe.PermissionError)
    return sorted(frappe.get_roles())


def can_open_page(name: str, user: str) -> bool:
    """Whether ``user`` may open the FAC Page ``name``, decided as ``get_page`` decides it."""
    return _page_access(name, user) == _OPEN


def roles_that_open_page(name: str) -> list[str]:
    """Roles that open the page: none for a personal page, which opens for its owner alone; for a
    shared page its listed roles while published, and always System Manager."""
    record = frappe.db.get_value("FAC Page", name, ["published", "visibility"], as_dict=True)
    if record is None or record.visibility != SHARED:
        return []
    roles = _listed_roles(name) if record.published else []
    return list(dict.fromkeys([*roles, SYSTEM_MANAGER]))


def _page_access(name: str, user: str) -> str:
    """``_OPEN``, ``_NOT_FOUND`` or ``_NOT_ALLOWED`` for ``user`` and the FAC Page ``name``.

    A personal page opens for its owner only, and is not found for anyone else, System Managers
    included. A published shared page opens for a System Manager or a holder of one of its roles,
    so a shared page with no roles is System Manager only. An unpublished shared page opens for a
    System Manager only, and is not found for anyone else.
    """
    if user == "Guest":
        return _NOT_ALLOWED
    record = frappe.db.get_value("FAC Page", name, ["published", "visibility", "owner"], as_dict=True)
    if record is None:
        return _NOT_FOUND
    if record.visibility != SHARED:
        return _OPEN if record.owner == user else _NOT_FOUND
    user_roles = set(frappe.get_roles(user))
    is_system_manager = SYSTEM_MANAGER in user_roles
    if not record.published and not is_system_manager:
        return _NOT_FOUND
    if is_system_manager or user_roles.intersection(_listed_roles(name)):
        return _OPEN
    return _NOT_ALLOWED


def _listed_roles(name: str) -> list[str]:
    """The roles in the page's FAC Page Role rows."""
    return frappe.get_all("FAC Page Role", filters={"parenttype": "FAC Page", "parent": name}, pluck="role")


def _preview(
    html: str | None, style: str | None, visibility: str, origin: str | None
) -> tuple[str | None, str | None]:
    """A page's static html, cleaned as a draft's, and its style, for the Pages list's preview.

    The list renders it in an empty-sandbox frame, so no script runs and nothing is fetched: it
    shows the page's layout, never its data. A page whose script builds it, or whose html is too
    large to carry in the list, has none.
    """
    if not html or len(html) > MAX_PREVIEW_HTML or len(style or "") > MAX_PREVIEW_STYLE:
        return None, None
    # Cleaned as get_page serves the page, then as a draft, which also drops link targets.
    cleaned = _draft_html(_served_html(html, False, visibility, origin))
    if not cleaned or len(cleaned) > MAX_PREVIEW_HTML:
        return None, None
    soup = BeautifulSoup(cleaned, "html.parser")
    # A skeleton of empty cards and tables the script fills would preview as a blank box.
    visible = soup.get_text(strip=True) or soup.find(["img", "svg"])
    if not visible or len(soup.find_all(True)) < PREVIEW_MIN_ELEMENTS:
        return None, None
    return cleaned, _served_style(style, visibility, origin)


def _served_html(html: str | None, draft: bool, visibility: str, origin: str | None) -> str | None:
    """The html a host page may render: a local shared published page's as approved on its publish
    card; a draft's, a personal page's and a marketplace page's cleaned of inline code."""
    if draft:
        return _draft_html(html)
    if visibility != SHARED or origin == MARKETPLACE:
        return _personal_html(html)
    return html


def _served_style(style: str | None, visibility: str, origin: str | None) -> str | None:
    """A local shared page's stylesheet as approved; a personal or marketplace page's cleaned."""
    if visibility != SHARED or origin == MARKETPLACE:
        return _personal_style(style)
    return style


def _personal_html(html: str | None) -> str | None:
    """A personal page's html without inline handlers, javascript: URLs or code-bearing tags.

    The page's code may only live in ``script``. Its frame runs no inline handler either (its
    policy allows only scripts carrying that render's nonce); this keeps the html inert anywhere else.
    """
    html = _sanitized(html, PERSONAL_DISALLOWED_TAGS)
    if not html or "style=" not in html:
        return html
    # An inline style shows at once too, so it gets the stylesheet's rules: nothing off this site.
    soup = BeautifulSoup(html, "html.parser")
    for element in soup.find_all(style=True):
        cleaned = _inline_style(element["style"])
        if cleaned:
            element["style"] = cleaned
        else:
            del element["style"]
    return str(soup)


def _draft_html(html: str | None) -> str | None:
    """A draft's html without inline handlers, form controls or link targets.

    Defence in depth for most of it: the host page already renders a draft in an empty-sandbox
    iframe, where none of these could run or submit. A link could still navigate that frame to a
    remote page, so anchors and image-map areas lose their href.
    """
    html = _sanitized(html, DRAFT_DISALLOWED_TAGS)
    if not html:
        return html
    soup = BeautifulSoup(html, "html.parser")
    for link in soup.find_all(["a", "area"]):
        for attr in ("href", "xlink:href", "target", "ping"):
            link.attrs.pop(attr, None)
    return str(soup)


def _sanitized(html: str | None, tags: list[str]) -> str | None:
    """``html`` through sanitize_html, without these tags.

    Frappe v15 before 15.122 has no ``disallowed_tags`` and allows some of these tags, so the
    output is cleaned of them again in case its parser found one that BeautifulSoup did not.
    """
    html = _without_tags(html, tags)
    if "disallowed_tags" in inspect.signature(sanitize_html).parameters:
        return sanitize_html(html, always_sanitize=True, disallowed_tags=tags)
    return _without_tags(sanitize_html(html, always_sanitize=True), tags)


def _without_tags(html: str | None, tags: list[str]) -> str | None:
    """``html`` with these tags taken out, keeping their text, and scripts and styles dropped whole.

    sanitize_html stays the boundary. This makes Frappe v15 match v16: v15's bleach escapes a
    disallowed tag into text the page shows, where v16's nh3 removes it.
    """
    if not html:
        return html
    soup = BeautifulSoup(html, "html.parser")
    for element in soup.find_all({tag.lower() for tag in tags}):
        if element.name in ("script", "style"):
            element.decompose()
        else:
            element.unwrap()
    return str(soup)


def _personal_style(style: str | None) -> str | None:
    """A personal page's stylesheet without @import, remote urls or code.

    It must not be able to load or send anything, wherever it is drawn. It is parsed as a browser
    parses it (escapes decoded, unterminated urls closed) and re-serialised from what survives, so
    the browser receives only what was checked. A stylesheet that does not parse cleanly is served
    empty.
    """
    if not style:
        return style
    try:
        nodes = tinycss2.parse_stylesheet(style, skip_comments=True, skip_whitespace=False)
        return "".join(_clean_node(node) for node in nodes)
    except _UnsafeStyle:
        return ""
    except Exception:
        frappe.log_error(title="FAC Page style could not be parsed")
        return ""


def _clean_node(node) -> str:
    """One rule or whitespace node, serialised, or "" for a rule that is dropped."""
    if node.type == "error":
        raise _UnsafeStyle(node.message)
    if node.type == "whitespace":
        return node.serialize()
    if node.type == "qualified-rule":
        if not _tokens_safe(node.prelude):
            return ""
        return f"{tinycss2.serialize(node.prelude)}{{{_clean_block(node.content)}}}"
    if node.type == "at-rule":
        if node.lower_at_keyword not in _ALLOWED_AT_RULES or node.content is None:
            return ""
        if not _tokens_safe(node.prelude):
            return ""
        prelude = tinycss2.serialize(node.prelude)
        return f"@{serialize_identifier(node.at_keyword)}{prelude}{{{_clean_block(node.content)}}}"
    return ""


def _clean_block(content) -> str:
    """A rule's body: its declarations that fetch nothing, and its nested rules, cleaned."""
    parts = []
    for node in tinycss2.parse_blocks_contents(content, skip_comments=True, skip_whitespace=True):
        parts.append(_clean_declaration(node) if node.type == "declaration" else _clean_node(node))
    return "".join(parts)


def _clean_declaration(node) -> str:
    """A declaration that fetches nothing and runs no code, serialised, or ""."""
    if node.lower_name in _CODE_PROPERTIES or not _tokens_safe(node.value):
        return ""
    important = " !important" if node.important else ""
    # The name is decoded, so it is escaped again: "x\\7d" must not close the rule.
    name = serialize_identifier(node.name)
    return f"{name}: {tinycss2.serialize(node.value).strip()}{important};"


def _inline_style(value: str) -> str:
    """An inline style attribute's declarations that fetch nothing, or "" if it does not parse."""
    try:
        parts = []
        for node in tinycss2.parse_blocks_contents(value, skip_comments=True, skip_whitespace=True):
            if node.type == "error":
                return ""
            if node.type == "declaration":
                parts.append(_clean_declaration(node))
        return "".join(parts)
    except Exception:
        return ""


def _tokens_safe(tokens, strings_are_urls: bool = False) -> bool:
    """Whether these tokens fetch nothing from another server and run no code."""
    for token in tokens:
        if token.type == "error":
            raise _UnsafeStyle(token.message)
        if token.type == "url" and not _is_same_origin(token.value):
            return False
        if token.type == "string" and strings_are_urls and not _is_same_origin(token.value):
            return False
        if token.type == "function":
            name = token.lower_name
            if name in _CODE_FUNCTIONS:
                return False
            if name == "url":
                args = [arg for arg in token.arguments if arg.type != "whitespace"]
                if len(args) != 1 or args[0].type != "string" or not _is_same_origin(args[0].value):
                    return False
                continue
            # var() or attr() would hand a fetching function a url from somewhere unchecked.
            if strings_are_urls and name not in _FETCHING_FUNCTIONS and name != "type":
                return False
            fetches = strings_are_urls or name in _FETCHING_FUNCTIONS
            if not _tokens_safe(token.arguments, strings_are_urls=fetches):
                return False
        elif token.type in ("() block", "[] block", "{} block"):
            if not _tokens_safe(token.content, strings_are_urls):
                return False
    return True


def _is_same_origin(url: str) -> bool:
    url = url.strip()
    return bool(_SAME_ORIGIN_URL.match(url)) and ".." not in url and "\\" not in url
