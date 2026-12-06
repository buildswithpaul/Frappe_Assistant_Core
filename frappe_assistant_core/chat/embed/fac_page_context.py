# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""The Page Context for a FAC Page open beside the chat: the page, and the other pages of its groups.

The chat sends only the page's name. Titles, descriptions and the doctypes each page reads come
from the records, and a page is named only if the user can open it, so a crafted name reveals
nothing.
"""

import frappe

from frappe_assistant_core.api.fac_page import can_open_page
from frappe_assistant_core.chat.page_app.access import group_pages
from frappe_assistant_core.utils.page_access import page_calls

MAX_SIBLINGS = 12
MAX_READS = 8


def fac_page_section(name: str, user: str) -> str:
    """The Page Context body (no heading) for the FAC Page ``name`` open beside ``user``'s chat, or ""."""
    try:
        return _section(name, user)
    except Exception:
        frappe.logger("frappe_assistant_core").exception("FAC Page context failed for %s", name)
        return ""


def _section(name: str, user: str) -> str:
    if not isinstance(name, str) or not name or not can_open_page(name, user):
        return ""
    title = frappe.db.get_value("FAC Page", name, "title")
    lines = [f'The user has the FAC Page "{title}" ({name}) open beside the chat.']
    groups = _groups_with_siblings(name, user)
    details = _page_details([page["name"] for _, siblings in groups for page in siblings])
    listed = {name}
    hidden = 0
    for group, siblings in groups:
        new = [page for page in siblings if page["name"] not in listed]
        if not new:
            lines.append(
                f'It is also a tab of the page group "{group.title}" ({group.name}), '
                "whose other pages are listed above."
            )
            continue
        lines.append(f'It is a tab of the page group "{group.title}" ({group.name}), with these other pages:')
        for page in new:
            listed.add(page["name"])
            if len(listed) - 1 > MAX_SIBLINGS:
                hidden += 1
                continue
            lines.append(_page_line(page, details.get(page["name"])))
    if hidden:
        lines.append(f"- and {hidden} more.")
    if len(listed) > 1:
        lines.append(
            "When the question may involve what another page tracks, read those doctypes with "
            "the read tools before answering."
        )
    return "\n".join(lines)


def _groups_with_siblings(name: str, user: str) -> list:
    """``[(group, siblings)]`` for each group holding ``name``, by title, with the other pages ``user`` can open."""
    group_names = set(
        frappe.get_all(
            "FAC Page Group Page",
            filters={"page": name, "parenttype": "FAC Page Group"},
            pluck="parent",
        )
    )
    if not group_names:
        return []
    groups = frappe.get_all(
        "FAC Page Group",
        filters={"name": ["in", list(group_names)]},
        fields=["name", "title"],
        order_by="title asc, name asc",
    )
    result = []
    for group in groups:
        siblings = [page for page in group_pages(group.name, user) if page["name"] != name]
        if siblings:
            result.append((group, siblings))
    return result


def _page_details(names: list[str]) -> dict:
    if not names:
        return {}
    return {
        row.name: row
        for row in frappe.get_all(
            "FAC Page", filters={"name": ["in", names]}, fields=["name", "description", "script"]
        )
    }


def _page_line(page: dict, detail) -> str:
    line = f'- "{page["title"]}" ({page["name"]})'
    description = " ".join((detail.description or "").split()).rstrip(".") if detail else ""
    if description:
        line += f": {description}"
    reads = sorted(page_calls(detail.script)["reads"])[:MAX_READS] if detail else []
    line += "."
    if reads:
        line += f" Reads: {', '.join(reads)}."
    return line
