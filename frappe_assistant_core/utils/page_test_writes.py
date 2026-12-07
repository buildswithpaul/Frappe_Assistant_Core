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

"""What a write a tested page asks for would do, worked out without running it."""

import frappe
from frappe import _
from frappe.model import child_table_fields, default_fields, table_fields

WOULD_SAVE, REFUSED, NOT_RUN = "would_save", "refused", "not_run"


def describe_write(method: str, args: dict, user: str) -> dict:
    """Whether ``user`` could make the write ``method`` asks for, and the reply a page would get.

    Returns ``{method, doctype, name, fields, outcome, reason, reply}``. Nothing is written:
    only Frappe's record writes are understood, and any other method is ``not_run``.
    """
    entry = {"method": method, "doctype": None, "name": None, "fields": None, "reason": None, "reply": None}
    normalised = _normalise(method, args or {})
    if normalised is None:
        return {**entry, "outcome": NOT_RUN}

    ptype, doctype, name, fields = normalised
    entry.update(doctype=doctype, name=name, fields=fields)
    standard_field = method == "frappe.client.set_value" and _is_standard_field((args or {}).get("fieldname"))
    reason = _refusal(ptype, doctype, name, fields, user, standard_field)
    if reason:
        return {**entry, "outcome": REFUSED, "reason": reason}
    return {**entry, "outcome": WOULD_SAVE, "reply": _reply(ptype, doctype, name, fields)}


def _normalise(method: str, args: dict) -> tuple[str, str, str | None, dict | None] | None:
    """``(ptype, doctype, name, fields)`` for a Frappe record write, or None for any other method."""
    if method == "frappe.client.insert":
        doc = _as_dict(args.get("doc"))
        return "create", doc.get("doctype"), None, _without_doctype(doc)
    if method == "frappe.client.set_value":
        fieldname = args.get("fieldname")
        value = args.get("value")
        fields = {fieldname: value} if value else _as_dict(fieldname)
        return "write", args.get("doctype"), args.get("name"), fields
    if method == "frappe.client.save":
        doc = _as_dict(args.get("doc"))
        # frappe.client.save of a record with no name inserts it.
        ptype = "write" if doc.get("name") else "create"
        return ptype, doc.get("doctype"), doc.get("name"), _without_doctype(doc)
    if method == "frappe.client.submit":
        doc = _as_dict(args.get("doc"))
        return "submit", doc.get("doctype"), doc.get("name"), None
    if method in ("frappe.client.delete", "frappe.client.cancel"):
        return method.rsplit(".", 1)[1], args.get("doctype"), args.get("name"), None
    return None


def _is_standard_field(fieldname) -> bool:
    """frappe.client.set_value's own refusal: a bare fieldname that is a standard field."""
    return isinstance(fieldname, str) and fieldname in (*default_fields, *child_table_fields)


def _as_dict(value) -> dict:
    if isinstance(value, str):
        try:
            value = frappe.parse_json(value)
        except ValueError:
            # set_value takes a bare fieldname with no value as "set it blank".
            return {value: ""}
    return dict(value) if isinstance(value, dict) else {}


def _without_doctype(doc: dict) -> dict:
    return {key: value for key, value in doc.items() if key != "doctype"}


def _refusal(
    ptype: str,
    doctype: str | None,
    name: str | None,
    fields: dict | None,
    user: str,
    standard_field: bool = False,
) -> str | None:
    """The fixed sentence a refusal gives, or None when the write is allowed."""
    if standard_field:
        # frappe.client.set_value refuses these before it reads the record.
        return _("Cannot edit standard fields")
    if not doctype or not frappe.db.exists("DocType", doctype):
        return _("{0} is not a DocType on this site.").format(doctype)
    if ptype != "create" and not (name and frappe.db.exists(doctype, name)):
        return _("{0} {1} does not exist.").format(doctype, name)
    if not frappe.has_permission(doctype, ptype, doc=name, user=user):
        return _("{0} may not {1} {2}.").format(user, ptype, doctype)
    locked = _fields_above_access(doctype, name, fields, user)
    if locked:
        return _("{0} may not change {1} on {2}.").format(user, ", ".join(locked), doctype)
    return None


def _fields_above_access(doctype: str, name: str | None, fields: dict | None, user: str) -> list[str]:
    """The fields above permlevel 0 the write would change that ``user`` cannot write.

    Level 0 is the record's own write permission, checked before this. A save sends the whole
    record, child rows and ``__`` keys included, so only the doctype's own fields are looked at.
    """
    if not fields:
        return []
    meta = frappe.get_meta(doctype)
    allowed = set(meta.get_permlevel_access("write", user=user))
    candidates = {
        fieldname: df
        for fieldname in fields
        if (df := meta.get_field(fieldname)) and df.permlevel and df.permlevel not in allowed
    }
    if not name:
        return [fieldname for fieldname in candidates if fields[fieldname] not in (None, "", [])]

    # Only a value that differs is a change. Child tables have no column to compare; a save
    # that sends them unchanged is the common case, so they are left to the level-0 check.
    columns = [fieldname for fieldname, df in candidates.items() if df.fieldtype not in table_fields]
    current = frappe.db.get_value(doctype, name, columns, as_dict=True) if columns else {}
    return [fieldname for fieldname in columns if current.get(fieldname) != fields[fieldname]]


def _reply(ptype: str, doctype: str, name: str | None, fields: dict | None) -> dict | None:
    """What the live call would return: the record as it would be after the write."""
    if ptype == "create":
        return {**(fields or {}), "doctype": doctype, "name": f"test-{frappe.generate_hash(length=8)}"}
    if ptype == "write":
        doc = frappe.get_doc(doctype, name)
        doc.apply_fieldlevel_read_permissions()
        return {**doc.as_dict(), **(fields or {})}
    return None
