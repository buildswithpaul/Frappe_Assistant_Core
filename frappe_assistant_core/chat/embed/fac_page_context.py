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
LOOK_FIRST = (
    "A question about it is about what it shows: look at it with browser_take_screenshot and "
    "read its page_text before answering, then check its figures with the read tools."
)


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
    title = _one_line(frappe.db.get_value("FAC Page", name, "title"))
    groups = _groups_with_siblings(name, user)
    # Each page once, under the first group that has it; only the first MAX_SIBLINGS are shown.
    order = list(dict.fromkeys(page["name"] for _, siblings in groups for page in siblings))
    shown = set(order[:MAX_SIBLINGS])
    details = _page_details([name, *shown])
    lines = [_open_page_line(title, name, details.get(name)), LOOK_FIRST]
    listed = set()
    for group, siblings in groups:
        group_label = f'the page group "{_one_line(group.title)}" ({group.name})'
        new = [page for page in siblings if page["name"] in shown and page["name"] not in listed]
        if new:
            lines.append(f"It is a tab of {group_label}, with these other pages:")
            lines.extend(_page_line(page, details.get(page["name"])) for page in new)
            listed.update(page["name"] for page in new)
        elif all(page["name"] in listed for page in siblings):
            lines.append(f"It is also a tab of {group_label}, whose other pages are listed above.")
    if len(order) > len(shown):
        lines.append(f"- and {len(order) - len(shown)} more pages.")
    if order:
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


def _one_line(text) -> str:
    """User-written text on one line, so a title or description cannot start a prompt line of its own."""
    return " ".join((text or "").split())


def _description(detail) -> str:
    return _one_line(detail.description).rstrip(".") if detail else ""


def _reads(detail) -> list[str]:
    return sorted(page_calls(detail.script)["reads"])[:MAX_READS] if detail else []


def _open_page_line(title: str, name: str, detail) -> str:
    """The open page's own line, with its description and reads, so a sibling's reads are never taken for its own."""
    line = f'The user has the FAC Page "{title}" ({name}) open beside the chat'
    description = _description(detail)
    line += f": {description}." if description else "."
    reads = _reads(detail)
    if reads:
        line += f" It reads: {', '.join(reads)}."
    return line


def _page_line(page: dict, detail) -> str:
    line = f'- "{_one_line(page["title"])}" ({page["name"]})'
    description = _description(detail)
    if description:
        line += f": {description}"
    reads = _reads(detail)
    line += "."
    if reads:
        line += f" Reads: {', '.join(reads)}."
    return line
