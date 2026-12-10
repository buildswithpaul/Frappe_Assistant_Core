# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""Read-only guard for records that came from a marketplace pack.

Only the installer (while its flag is set) may change a pack record's content or provenance.
Visibility, owner, roles and published stay editable; to change content, make a local copy.
"""

import frappe
from frappe import _

from frappe_assistant_core.marketplace.flags import INSTALLING_FLAG
from frappe_assistant_core.marketplace.hashing import CONTENT_FIELDS, JSON_FIELDS, _normalise_arguments

PROVENANCE_FIELDS = {
    "FAC Page": ["marketplace_pack", "content_hash", "origin"],
    "FAC Skill": ["marketplace_pack", "content_hash"],
    "Prompt Template": ["marketplace_pack", "content_hash"],
}


def _normal(fieldname: str, value):
    if fieldname in JSON_FIELDS and isinstance(value, str):
        value = frappe.parse_json(value)
    if fieldname == "arguments":
        return _normalise_arguments(value)
    # Desk sends an emptied field as "" where the stored row holds NULL.
    return None if value in ("", None) else value


def _differs(doc, stored, fieldnames: list[str]) -> bool:
    return any(_normal(name, doc.get(name)) != _normal(name, stored.get(name)) for name in fieldnames)


def assert_unlocked(doc) -> None:
    """Throw when `doc` is a marketplace record being edited outside the installer."""
    if frappe.flags.get(INSTALLING_FLAG):
        return
    provenance = PROVENANCE_FIELDS[doc.doctype]
    if doc.is_new():
        if doc.marketplace_pack:
            frappe.throw(_("Only the marketplace installer can create a marketplace record."))
        return
    stored = doc.get_doc_before_save() or frappe.get_doc(doc.doctype, doc.name)
    pack = stored.marketplace_pack
    if pack and _differs(doc, stored, CONTENT_FIELDS[doc.doctype] + provenance):
        frappe.throw(
            _(
                "{0} comes from the marketplace pack {1} and can't be edited. Make a local copy to change it."
            ).format(doc.name, pack)
        )
    if not pack and doc.marketplace_pack:
        frappe.throw(_("Only the marketplace installer can link a record to a marketplace pack."))
