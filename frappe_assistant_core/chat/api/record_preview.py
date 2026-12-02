# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""
Record preview — what a record looks like right now, for the delete and update approval cards.

Display only. The card shows the record's title, status, a few identifying values and the
current values of the fields the tool will change, so the user approves against the real record.
Nothing is returned that the user could not read in the Desk: the record is checked for read
permission, and each field is checked against the user's permission level for it.
"""

import json

import frappe
from frappe import _
from frappe.model import no_value_fields

PARTY_FIELDS = ("customer", "supplier", "party_name", "employee")
TOTAL_FIELDS = ("grand_total", "total")
MAX_IDENTIFYING = 3


def _requested_fields(fields: str | list | None) -> list[str]:
    """The field names asked for: a list, or a JSON string of one (a GET query sends a string)."""
    if isinstance(fields, str):
        try:
            fields = json.loads(fields) if fields.strip() else []
        except ValueError:
            frappe.throw(_("fields must be a JSON list of field names"), frappe.ValidationError)
    if fields is None:
        return []
    if not isinstance(fields, list) or not all(isinstance(f, str) for f in fields):
        frappe.throw(_("fields must be a JSON list of field names"), frappe.ValidationError)
    return fields


def _identifying(doc) -> list[dict]:
    """The party and the total, when the doctype has them and the user may read them."""
    meta = doc.meta
    out = []
    for group in (PARTY_FIELDS, TOTAL_FIELDS):
        fieldname = next((f for f in group if meta.has_field(f)), None)
        df = meta.get_field(fieldname) if fieldname else None
        value = doc.get(fieldname) if df else None
        if df is None or value in (None, "") or not _readable(doc, df):
            continue
        out.append({"label": _(df.label or fieldname), "value": _display_value(doc, df, value)})
    return out[:MAX_IDENTIFYING]


def _display_value(doc, df, value):
    """The value formatted for display, except one Frappe has masked: its placeholder is text, and
    formatting it as a Currency or Float would turn it into "0.00"."""
    if df.fieldname in (doc.flags.get("masked_fieldnames") or ()):
        return value
    return frappe.format_value(value, df, doc=doc)


def _readable(doc, df) -> bool:
    return (
        df.fieldtype not in no_value_fields
        and df.fieldtype != "Password"
        and doc.has_permlevel_access_to(df.fieldname, df, permission_type="read")
    )


def _readable_value(doc, fieldname: str | None):
    """The field's value when the doctype has it and the user may read it, else None."""
    df = doc.meta.get_field(fieldname) if fieldname else None
    return doc.get(fieldname) if df is not None and _readable(doc, df) else None


@frappe.whitelist(methods=["GET"])
def record_preview(doctype: str, name: str, fields: str | list | None = None) -> dict:
    """Title, status, identifying values and the requested field values of one record.

    A user without read on the doctype gets the same PermissionError whether or not the record
    exists, so the endpoint cannot be used to probe for names. Past that gate a missing record
    raises DoesNotExistError. Unknown, unreadable and Password fields are left out silently.
    """
    if not frappe.has_permission(doctype, "read"):
        frappe.throw(_("You do not have permission to read {0}").format(_(doctype)), frappe.PermissionError)
    doc = frappe.get_doc(doctype, name)
    if not doc.has_permission("read"):
        frappe.throw(
            _("You do not have permission to read {0} {1}").format(_(doctype), name), frappe.PermissionError
        )
    # Strips fields above the user's permlevel and masks the ones an admin marked Mask, exactly as
    # every Frappe read path does; everything below reads from this doc only.
    doc.apply_fieldlevel_read_permissions()

    meta = doc.meta
    values = {}
    for fieldname in _requested_fields(fields):
        df = meta.get_field(fieldname)
        if df is not None and _readable(doc, df):
            values[fieldname] = doc.get(fieldname)

    return {
        "doctype_label": _(doctype),
        "title": _readable_value(doc, meta.title_field) or doc.name,
        "docstatus": doc.docstatus,
        "status": _readable_value(doc, "status"),
        "identifying": _identifying(doc),
        "values": values,
    }
