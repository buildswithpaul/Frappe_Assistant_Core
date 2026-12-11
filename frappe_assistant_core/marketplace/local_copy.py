# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""Make a local copy of a marketplace record: the way to change what a pack installed."""

import frappe
from frappe import _

from frappe_assistant_core.marketplace.hashing import ARGUMENT_KEYS, CONTENT_FIELDS

COPY_ID_FIELD = {"FAC Skill": "skill_id", "Prompt Template": "prompt_id", "FAC Page": "slug"}


def _free_copy_id(doctype: str, base: str) -> str:
    fieldname = COPY_ID_FIELD[doctype]
    candidate, n = f"{base}-copy", 1
    while frappe.db.exists(doctype, {fieldname: candidate}):
        n += 1
        candidate = f"{base}-copy-{n}"
    return candidate


def _page_values(source) -> dict:
    return {
        "title": source.title,
        "description": source.description,
        "slug": _free_copy_id("FAC Page", source.slug),
        "origin": "Local",
        "visibility": "Only me",
        "published": 0,
    }


def _template_values(doctype: str, source) -> dict:
    id_field = COPY_ID_FIELD[doctype]
    return {
        "arguments": [{key: row.get(key) for key in ARGUMENT_KEYS} for row in source.get("arguments") or []],
        id_field: _free_copy_id(doctype, source.get(id_field)),
        "visibility": "Private",
        "status": "Draft",
    }


def make_local_copy(doctype: str, name: str) -> str:
    """Copy a marketplace record's content into a new, editable record of the caller's own."""
    if doctype not in COPY_ID_FIELD:
        frappe.throw(_("{0} cannot be copied from the marketplace.").format(doctype))
    is_page = doctype == "FAC Page"
    # A page copy carries the source's script, so the caller must be allowed to change the source.
    frappe.has_permission(doctype, "write" if is_page else "read", doc=name, throw=True)
    source = frappe.get_doc(doctype, name)
    if not source.marketplace_pack:
        frappe.throw(_("{0} isn't from a marketplace pack, so it can be edited as it is.").format(name))
    values = {field: source.get(field) for field in CONTENT_FIELDS[doctype]}
    if is_page:
        values["manifest"] = frappe.parse_json(values["manifest"]) if values["manifest"] else None
        values.update(_page_values(source))
    else:
        values.update(_template_values(doctype, source))
    copy = frappe.get_doc({"doctype": doctype, **values})
    copy.insert()
    return copy.name
