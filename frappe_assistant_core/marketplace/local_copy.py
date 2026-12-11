# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""Make a local copy of a marketplace record: the way to change what a pack installed."""

import frappe
from frappe import _

from frappe_assistant_core.marketplace.fetch import FetchError, parse_url
from frappe_assistant_core.marketplace.hashing import ARGUMENT_KEYS, CONTENT_FIELDS
from frappe_assistant_core.marketplace.sync import INSTALLED, REPO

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


def _provenance(source) -> dict:
    """What the copy remembers of its original, to tell later whether a pack update changed it."""
    return {
        "copied_from": source.name,
        "copied_from_hash": source.content_hash,
        "copied_from_commit": frappe.db.get_value(INSTALLED, source.marketplace_pack, "installed_commit"),
    }


def _changes_url(repo_url: str | None, old: str | None, new: str | None) -> str | None:
    """The host's comparison of the pack's repo between the two commits."""
    if not (repo_url and old and new):
        return None
    try:
        addr = parse_url(repo_url)
    except FetchError:
        return None
    if addr.host == "github":
        return f"https://github.com/{addr.owner}/{addr.name}/compare/{old}...{new}"
    return f"https://gitlab.com/{addr.owner}/{addr.name}/-/compare/{old}...{new}"


def original_update(doctype: str, copy) -> dict | None:
    """The original's name, title and a link to the pack's changes, when an update changed it since `copy`.

    Only the installer changes a pack record's content, so a different hash means an update did.
    Nothing is said once the original is gone or unlinked, or to a user who cannot read it.
    """
    if not copy.get("copied_from"):
        return None
    original = frappe.db.get_value(
        doctype, copy.copied_from, ["name", "title", "content_hash", "marketplace_pack"], as_dict=True
    )
    if not original or not original.marketplace_pack or original.content_hash == copy.copied_from_hash:
        return None
    if not frappe.has_permission(doctype, "read", doc=original.name):
        return None
    installed = frappe.db.get_value(
        INSTALLED, original.marketplace_pack, ["repo", "installed_commit"], as_dict=True
    )
    repo_url = frappe.db.get_value(REPO, installed.repo, "url") if installed else None
    return {
        "original": original.name,
        "title": original.title or original.name,
        "changes_url": _changes_url(
            repo_url, copy.copied_from_commit, installed and installed.installed_commit
        ),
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
    values = {field: source.get(field) for field in CONTENT_FIELDS[doctype]} | _provenance(source)
    if is_page:
        values["manifest"] = frappe.parse_json(values["manifest"]) if values["manifest"] else None
        values.update(_page_values(source))
    else:
        values.update(_template_values(doctype, source))
    copy = frappe.get_doc({"doctype": doctype, **values})
    copy.insert()
    return copy.name
