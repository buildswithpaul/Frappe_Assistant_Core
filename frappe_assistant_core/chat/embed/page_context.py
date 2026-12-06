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
"""Which page a widget user is on in another Frappe app, as one server-written prompt line.

Desk answers this through browser tools. Standalone apps (Helpdesk, CRM,
Insights…) cannot, so the widget sends the page's path with each message.
No client text reaches the prompt: a path can come from a link anyone sent the
user, and page text such as a ticket subject is written by outsiders. The line
names only the app, and a document once it is confirmed to exist and be
readable; the model then reads that document through its tools, under the
user's own permissions.
"""

import json
import re
from urllib.parse import unquote

import frappe

from frappe_assistant_core.api.fac_page import can_open_page
from frappe_assistant_core.chat.embed.apps import discover_spa_apps
from frappe_assistant_core.chat.embed.fac_page_context import fac_page_section

FAC_PAGE = "FAC Page"

# Per app, the paths (after the app's route) that show one document.
PAGE_DOCUMENTS = {
    "helpdesk": [
        (r"tickets/(?P<name>[^/]+)", "HD Ticket"),
        (r"my-tickets/(?P<name>[^/]+)", "HD Ticket"),
    ],
    "crm": [(r"leads/(?P<name>[^/]+)", "CRM Lead"), (r"deals/(?P<name>[^/]+)", "CRM Deal")],
    "insights": [
        (r"dashboards/(?P<name>[^/]+)", "Insights Dashboard v3"),
        (r"workbook/[^/]+/chart/(?P<name>[^/]+)", "Insights Chart v3"),
        (r"workbook/[^/]+/query/(?P<name>[^/]+)", "Insights Query v3"),
    ],
}
SAFE_PATH = re.compile(r"/[A-Za-z0-9._~%/-]{0,199}")
SAFE_NAME = re.compile(r"[A-Za-z0-9._-]{1,140}")

# While the faco plugin is on, its Insights tools read a dashboard's numbers; get_document only its layout.
INSIGHTS_TOOLS = {
    "Insights Dashboard v3": "get_insights_dashboard",
    "Insights Chart v3": "get_insights_chart",
}


def insights_tools_enabled() -> bool:
    return bool(frappe.db.get_value("FAC Plugin Configuration", "faco", "enabled"))


# While the faco plugin is on, a CRM record's notes, calls and emails come from its timeline tool.
CRM_RECORDS = {"CRM Lead": ("lead", "leads"), "CRM Deal": ("deal", "deals")}


def how_to_read(doctype: str, name: str) -> str:
    tool = INSIGHTS_TOOLS.get(doctype)
    if tool and insights_tools_enabled():
        return f'read it with {tool} (name "{name}")'
    if doctype in CRM_RECORDS and insights_tools_enabled():
        noun, route = CRM_RECORDS[doctype]
        return (
            f'read its history with get_crm_activity (doctype "{doctype}", name "{name}"). "This {noun}" '
            f"means this record, never an ERPNext Lead or Contact; link it as /crm/{route}/{name}. Before "
            "emailing it, converting it or adding notes, tasks or calls, load the crm-follow-up skill"
        )
    return f'read it with get_document (doctype "{doctype}", name "{name}")'


def render_page_context(raw) -> str:
    """The prompt section for a widget message's page or the FAC Page beside the chat, or "". Never raises."""
    name = _fac_page_name(raw)
    if name:
        body = fac_page_section(name, frappe.session.user)
        return "\n\n## Page Context\n\n" + body if body else ""
    try:
        page = _resolve(raw)
    except Exception:
        return ""
    if not page:
        return ""
    if page["doctype"]:
        line = (
            f"The user is viewing {page['doctype']} {page['name']} in {page['title']}. When the "
            f"question is about it, {how_to_read(page['doctype'], page['name'])}."
        )
    else:
        line = f"The user is on a {page['title']} page."
    return "\n\n## Page Context\n\n" + line


def storable_context(context):
    """What FAC Chat Message can store for this context.

    A widget page, or a FAC Page beside the chat that the user can open, becomes a
    "Page" record; its Context Type Select has neither "app_page" nor "fac_page".
    Any other context is passed through unchanged.
    """
    if isinstance(context, dict) and context.get("type") == "fac_page":
        name = _fac_page_name(context)
        if not name or not can_open_page(name, frappe.session.user):
            return None
        return {"type": "Page", "url": f"/app/fac-pages/{name}", "doctype": FAC_PAGE, "name": name}
    if not isinstance(context, dict) or context.get("type") != "app_page":
        return context or None
    try:
        page = _resolve(context)
    except Exception:
        page = None
    if not page:
        return None
    return {"type": "Page", "url": page["path"], "doctype": page["doctype"], "name": page["name"]}


def _fac_page_name(raw) -> str | None:
    """The page name of a ``{"type": "fac_page", "name"}`` context, or None for any other context."""
    try:
        data = json.loads(raw) if isinstance(raw, str) else raw
    except ValueError:
        return None
    if not isinstance(data, dict) or data.get("type") != "fac_page":
        return None
    name = data.get("name")
    return name if isinstance(name, str) and SAFE_NAME.fullmatch(name) else None


def _resolve(raw) -> dict | None:
    data = json.loads(raw) if isinstance(raw, str) else raw
    if not isinstance(data, dict) or data.get("type") != "app_page":
        return None
    path = data.get("path")
    if not isinstance(path, str) or not SAFE_PATH.fullmatch(path):
        return None
    path = path.rstrip("/") or "/"
    app = next(
        (a for a in discover_spa_apps() if path == a["route"] or path.startswith(a["route"] + "/")),
        None,
    )
    if not app:
        return None
    doctype, name = _document_on(app["app"], path[len(app["route"]) :].lstrip("/")) or (None, None)
    return {"title": app["title"], "path": path, "doctype": doctype, "name": name}


def _document_on(app: str, rest: str) -> tuple[str, str] | None:
    for pattern, doctype in PAGE_DOCUMENTS.get(app, []):
        match = re.fullmatch(pattern, rest)
        if not match:
            continue
        name = unquote(match.group("name"))
        if not SAFE_NAME.fullmatch(name):
            return None
        if (
            frappe.db.exists("DocType", doctype)
            and frappe.db.exists(doctype, name)
            and frappe.has_permission(doctype, "read", doc=name)
        ):
            return doctype, name
        return None
    return None
