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
"""What the roles a shared FAC Page goes live for cannot read or write.

A page's script reads data through Desk's ``frappe`` as each viewer, so a role without access to a
doctype the script uses sees that part of the page empty. This reads the doctypes out of the script
and checks each shared role against them, at the role level only: User Permissions and other
record-level rules depend on the user, not the role. Calls it cannot read (a custom server method,
a doctype built at runtime) are listed as unchecked, never guessed.
"""

import re
from typing import Any, Dict, List, Optional, Set

import frappe
from frappe import _
from frappe.permissions import ALL_USER_ROLE, GUEST_ROLE, SYSTEM_USER_ROLE, get_perms_for

# A page opens in Desk, so each viewer also holds the roles every desk user has.
VIEWER_AUTOMATIC_ROLES = (ALL_USER_ROLE, GUEST_ROLE, SYSTEM_USER_ROLE)

_QUOTED = r"""(?P<q>['"`])(?P<val>(?:(?!(?P=q))[^\\$]|\\.)+?)(?P=q)"""
_DB_READS = r"get_list|get_all|get_value|get_doc|count|exists"
_DB_READ = re.compile(rf"frappe\.db\.({_DB_READS})\(\s*{_QUOTED}")
_DB_READ_ANY = re.compile(rf"frappe\.db\.({_DB_READS})\(\s*([^\s,)]+)")
_DB_WRITES = {"set_value": "write", "delete_doc": "delete"}
_DB_WRITE = re.compile(rf"frappe\.db\.(set_value|delete_doc)\(\s*{_QUOTED}")
_DB_INSERT = re.compile(r"frappe\.db\.insert\(\s*\{")
_CALL = re.compile(r"frappe\.x?call\(")
_DOCTYPE_KEY = re.compile(rf"doctype\s*:\s*{_QUOTED}")
_METHOD_KEY = re.compile(rf"method\s*:\s*{_QUOTED}")
_FIRST_ARG = re.compile(rf"\s*{_QUOTED}")
# What each frappe.client method does to the doctype it is given.
_CLIENT_PTYPES = {
    "get_list": "read",
    "get_count": "read",
    "get_value": "read",
    "get": "read",
    "get_single_value": "read",
    "insert": "create",
    "insert_many": "create",
    "set_value": "write",
    "save": "write",
    "delete": "delete",
}
# How far past a call to look for its method and doctype: one call's argument object.
_WINDOW = 400


def page_calls(script: str) -> Dict[str, Any]:
    """The doctypes ``script`` reads and writes, and the calls it makes that cannot be read."""
    script = script or ""
    reads: Set[str] = {m.group("val") for m in _DB_READ.finditer(script)}
    writes: Dict[str, Set[str]] = {}
    unchecked: List[str] = []

    for match in _DB_READ_ANY.finditer(script):
        if match.group(2)[0] not in "'\"`" or not _DB_READ.match(script, match.start()):
            unchecked.append(f"frappe.db.{match.group(1)}({match.group(2)}")
    for match in _DB_WRITE.finditer(script):
        writes.setdefault(match.group("val"), set()).add(_DB_WRITES[match.group(1)])
    for match in _DB_INSERT.finditer(script):
        doctype = _DOCTYPE_KEY.search(script, match.end(), match.end() + _WINDOW)
        if doctype:
            writes.setdefault(doctype.group("val"), set()).add("create")
        else:
            unchecked.append("frappe.db.insert")
    for match in _CALL.finditer(script):
        window = script[match.end() : match.end() + _WINDOW]
        method = _METHOD_KEY.search(window) or _FIRST_ARG.match(window)
        if not method:
            unchecked.append("frappe.call")
            continue
        name = method.group("val")
        ptype = (
            _CLIENT_PTYPES.get(name.removeprefix("frappe.client."))
            if name.startswith("frappe.client.")
            else None
        )
        doctype = _DOCTYPE_KEY.search(window) if ptype else None
        if not doctype:
            unchecked.append(name)
        elif ptype == "read":
            reads.add(doctype.group("val"))
        else:
            writes.setdefault(doctype.group("val"), set()).add(ptype)
    return {"reads": reads, "writes": writes, "unchecked": unchecked}


def access_gaps(script: str, roles: List[str]) -> Dict[str, Any]:
    """What fails for everyone, and what each role cannot do, among the doctypes ``script`` uses."""
    calls = page_calls(script)
    needs: Dict[str, Set[str]] = {doctype: {"read"} for doctype in calls["reads"]}
    for doctype, ptypes in calls["writes"].items():
        needs.setdefault(doctype, set()).update(ptypes)

    everyone: List[Dict[str, str]] = []
    by_role: List[Dict[str, str]] = []
    for doctype in sorted(needs):
        if not frappe.db.exists("DocType", doctype):
            everyone.append({"doctype": doctype, "reason": "missing"})
            continue
        if frappe.get_meta(doctype).istable:
            # Desk refuses a child table's list unless it is read through its parent.
            if "read" in needs[doctype]:
                everyone.append({"doctype": doctype, "reason": "child_table"})
            continue
        for role in roles:
            held = _role_ptypes(doctype, role)
            for ptype in sorted(needs[doctype] - held):
                by_role.append({"role": role, "doctype": doctype, "ptype": ptype})
    return {"everyone": everyone, "by_role": by_role, "unchecked": calls["unchecked"]}


def _role_ptypes(doctype: str, role: str) -> Set[str]:
    """The ptypes a viewer holding ``role`` has on ``doctype`` at level 0, as Desk resolves them."""
    roles = [role, *VIEWER_AUTOMATIC_ROLES]
    # A doctype with any Custom DocPerm uses those rows instead of its DocPerm, as Frappe does.
    custom = frappe.db.exists("Custom DocPerm", {"parent": doctype})
    perms = get_perms_for(roles, "Custom DocPerm" if custom else "DocPerm", filters={"parent": doctype})
    return {ptype for ptype in ("read", "write", "create", "delete") if any(p.get(ptype) for p in perms)}


def page_access_gaps(doc: Any) -> Optional[Dict[str, Any]]:
    """The gaps of a FAC Page that is live for its roles; ``None`` for a draft or a personal page."""
    if doc.visibility != "Shared" or not doc.published:
        return None
    return access_gaps(doc.script, [row.role for row in doc.get("roles") or []])


_PTYPE_SENTENCES = {
    "read": "{role} can't read {doctype}, so what the page reads from it stays empty for them.",
    "create": "{role} can't create {doctype} records, so saving them from the page fails for them.",
    "write": "{role} can't change {doctype} records, so saving them from the page fails for them.",
    "delete": "{role} can't delete {doctype} records, so deleting them from the page fails for them.",
}
_EVERYONE_SENTENCES = {
    "child_table": "No one can list {doctype} directly (it is a child table), so that part of the page "
    "stays empty for everyone; read it through its parent.",
    "missing": "{doctype} doesn't exist on this site, so that part of the page stays empty for everyone.",
}


def access_sentences(gaps: Dict[str, Any]) -> List[str]:
    """One plain sentence per gap, for FACO's reply and the page's notice."""
    sentences = [_(_EVERYONE_SENTENCES[g["reason"]]).format(doctype=g["doctype"]) for g in gaps["everyone"]]
    sentences += [_(_PTYPE_SENTENCES[g["ptype"]]).format(**g) for g in gaps["by_role"]]
    if gaps["unchecked"]:
        sentences.append(_("Not checked: {0}.").format(", ".join(gaps["unchecked"])))
    return sentences
