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
and checks each shared role against them, at the role level only: User Permissions, ``if_owner``
rows and other record-level rules depend on the user, not the role. Calls it cannot read (a custom
server method, a doctype built at runtime) are listed as unchecked, never guessed.
"""

import re
from typing import Any, Dict, List, Optional, Set, Tuple

import frappe
from frappe import _
from frappe.permissions import ALL_USER_ROLE, GUEST_ROLE, SYSTEM_USER_ROLE

# A page opens in Desk, so each viewer also holds the roles every desk user has.
VIEWER_AUTOMATIC_ROLES = (ALL_USER_ROLE, GUEST_ROLE, SYSTEM_USER_ROLE)
_PTYPES = ("select", "read", "write", "create", "delete")

_QUOTED = r"""(?P<q>['"`])(?P<val>(?:(?!(?P=q))[^\\$]|\\.)+?)(?P=q)"""
_LITERAL = re.compile(_QUOTED)
_FIRST_TOKEN = re.compile(r"[^\s,)]*")
# Desk's own frappe, not foo.frappe.
_START = r"(?<![\w$.])"
# Listing accepts select; reading a value or a document needs read.
_DB_LIST_READS = ("get_list", "get_all", "count", "exists")
_DB_FULL_READS = ("get_value", "get_doc", "get_single_value")
_DB_READ = re.compile(rf"{_START}frappe\.db\.({'|'.join(_DB_LIST_READS + _DB_FULL_READS)})\(\s*")
_DB_WRITES = {"set_value": "write", "delete_doc": "delete"}
_DB_WRITE = re.compile(rf"{_START}frappe\.db\.(set_value|delete_doc)\(\s*")
_DB_INSERT = re.compile(rf"{_START}frappe\.db\.insert\(\s*\{{")
_CALL = re.compile(rf"{_START}frappe\.x?call\(\s*")
# fac.list reads a doctype as frappe.db.get_list does; it only answers null where that is refused.
_FAC_LIST = re.compile(rf"{_START}fac\.list\(\s*")
_ANY_CALL = re.compile(rf"{_START}(?:frappe\.(?:db\.\w+|x?call)|fac\.list)\(")


def _key(names: str) -> "re.Pattern[str]":
    return re.compile(rf"(?<![\w$])['\"]?(?:{names})['\"]?\s*:\s*")


_DOCTYPE_KEY = _key("doctype")
_METHOD_KEY = _key("method")
# The parent a child table is read through: frappe.db.get_list's and frappe.client's names for it.
_DB_PARENT_KEY = _key("parent_doctype")
_CLIENT_PARENT_KEY = _key("parent")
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
_CLIENT_LIST_READS = ("get_list", "get_count")
# The most a call's arguments are read for; they end sooner at the next frappe call.
_WINDOW = 400


def _args(script: str, start: int) -> str:
    """The text of one call's arguments, from ``start`` up to the next frappe call."""
    following = _ANY_CALL.search(script, start, start + _WINDOW)
    return script[start : following.start() if following else start + _WINDOW]


def _literal(text: str, pos: int = 0) -> Optional[str]:
    match = _LITERAL.match(text, pos)
    return match.group("val") if match else None


def _key_value(key: "re.Pattern[str]", args: str) -> Tuple[bool, Optional[str]]:
    """Whether ``args`` names ``key``, and its value when that is a plain string."""
    match = key.search(args)
    return (True, _literal(args, match.end())) if match else (False, None)


def page_calls(script: str) -> Dict[str, Any]:
    """The doctypes ``script`` reads and writes, and the calls it makes that cannot be read.

    ``full_reads`` are the doctypes read as a value or a document (``select`` is not enough);
    ``parents`` maps a doctype to the parents it is read through (``None`` when not a string).
    """
    script = script or ""
    reads: Set[str] = set()
    full_reads: Set[str] = set()
    parents: Dict[str, Set[Optional[str]]] = {}
    writes: Dict[str, Set[str]] = {}
    unchecked: List[str] = []

    def read(doctype: str, full: bool, args: str, parent_key: "re.Pattern[str]") -> None:
        reads.add(doctype)
        if full:
            full_reads.add(doctype)
        named, parent = _key_value(parent_key, args)
        if named:
            parents.setdefault(doctype, set()).add(parent)

    for match in _DB_READ.finditer(script):
        args = _args(script, match.end())
        doctype = _literal(args)
        if doctype:
            read(doctype, match.group(1) in _DB_FULL_READS, args, _DB_PARENT_KEY)
        else:
            unchecked.append(f"frappe.db.{match.group(1)}({_FIRST_TOKEN.match(args).group()}")
    for match in _FAC_LIST.finditer(script):
        args = _args(script, match.end())
        doctype = _literal(args)
        if doctype:
            read(doctype, False, args, _DB_PARENT_KEY)
        else:
            unchecked.append(f"fac.list({_FIRST_TOKEN.match(args).group()}")
    for match in _DB_WRITE.finditer(script):
        args = _args(script, match.end())
        doctype = _literal(args)
        if doctype:
            writes.setdefault(doctype, set()).add(_DB_WRITES[match.group(1)])
        else:
            unchecked.append(f"frappe.db.{match.group(1)}({_FIRST_TOKEN.match(args).group()}")
    for match in _DB_INSERT.finditer(script):
        doctype = _key_value(_DOCTYPE_KEY, _args(script, match.end()))[1]
        if doctype:
            writes.setdefault(doctype, set()).add("create")
        else:
            unchecked.append("frappe.db.insert")
    for match in _CALL.finditer(script):
        args = _args(script, match.end())
        name = _literal(args) or _key_value(_METHOD_KEY, args)[1]
        if not name:
            unchecked.append("frappe.call")
            continue
        client = name.removeprefix("frappe.client.") if name.startswith("frappe.client.") else None
        ptype = _CLIENT_PTYPES.get(client)
        doctype = _key_value(_DOCTYPE_KEY, args)[1] if ptype else None
        if not doctype:
            unchecked.append(name)
        elif ptype == "read":
            read(doctype, client not in _CLIENT_LIST_READS, args, _CLIENT_PARENT_KEY)
        else:
            writes.setdefault(doctype, set()).add(ptype)
    return {
        "reads": reads,
        "full_reads": full_reads,
        "parents": parents,
        "writes": writes,
        "unchecked": unchecked,
    }


def access_gaps(script: str, roles: List[str]) -> Dict[str, Any]:
    """What fails for everyone, and what each role cannot do, among the doctypes ``script`` uses."""
    calls = page_calls(script)
    needs: Dict[str, Set[str]] = {doctype: {"read"} for doctype in calls["reads"]}
    for doctype, ptypes in calls["writes"].items():
        needs.setdefault(doctype, set()).update(ptypes)
    full_reads: Set[str] = set(calls["full_reads"])

    everyone: List[Dict[str, str]] = []
    unchecked: List[str] = list(calls["unchecked"])
    checked: Dict[str, Set[str]] = {}
    for doctype in sorted(needs):
        if not frappe.db.exists("DocType", doctype):
            everyone.append({"doctype": doctype, "reason": "missing"})
        elif not frappe.get_meta(doctype).istable:
            checked.setdefault(doctype, set()).update(needs[doctype])
        elif "read" in needs[doctype]:
            # Desk refuses a child table's rows unless they are read through their parent, and
            # then checks the parent.
            through = calls["parents"].get(doctype)
            if not through:
                everyone.append({"doctype": doctype, "reason": "child_table"})
            for parent in sorted(through or (), key=str):
                if parent and frappe.db.exists("DocType", parent):
                    checked.setdefault(parent, set()).add("read")
                    if doctype in full_reads:
                        full_reads.add(parent)
                else:
                    unchecked.append(f"{doctype} ({parent or '?'})")

    by_role: List[Dict[str, str]] = []
    for doctype in sorted(checked):
        for role in roles:
            held = _role_ptypes(doctype, role)
            if "select" in held and doctype not in full_reads:
                held.add("read")
            for ptype in sorted(checked[doctype] - held):
                by_role.append({"role": role, "doctype": doctype, "ptype": ptype})
    return {"everyone": everyone, "by_role": by_role, "unchecked": unchecked}


def _role_ptypes(doctype: str, role: str) -> Set[str]:
    """The ptypes a viewer holding ``role`` has on ``doctype`` at level 0, as Desk resolves them."""
    # A doctype with any Custom DocPerm uses those rows instead of its DocPerm, as Frappe does.
    custom = frappe.db.exists("Custom DocPerm", {"parent": doctype})
    perms = frappe.get_all(
        "Custom DocPerm" if custom else "DocPerm",
        filters={
            "parent": doctype,
            "permlevel": 0,
            "role": ["in", [role, *VIEWER_AUTOMATIC_ROLES]],
        },
        fields=list(_PTYPES),
    )
    return {ptype for ptype in _PTYPES if any(p.get(ptype) for p in perms)}


def page_access_gaps(doc: Any) -> Optional[Dict[str, Any]]:
    """The gaps of a FAC Page that is live for its roles; ``None`` for a draft or a personal page."""
    if doc.visibility != "Shared" or not doc.published:
        return None
    try:
        return access_gaps(doc.script, [row.role for row in doc.get("roles") or []])
    except Exception:
        # Advisory only: a failed check must never stop the page from opening or publishing.
        frappe.logger("frappe_assistant_core").exception("FAC Page access check failed: %s", doc.name)
        return None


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


_NOTICE_LINES = {
    "read": "{role} can't read {doctypes}.",
    "create": "{role} can't create {doctypes} records.",
    "write": "{role} can't change {doctypes} records.",
    "delete": "{role} can't delete {doctypes} records.",
}


def access_notice_lines(gaps: Dict[str, Any]) -> List[str]:
    """The page's Desk notice: one line per role and kind of gap, so many doctypes stay readable."""
    lines = [_(_EVERYONE_SENTENCES[g["reason"]]).format(doctype=g["doctype"]) for g in gaps["everyone"]]
    grouped: Dict[tuple, List[str]] = {}
    for gap in gaps["by_role"]:
        grouped.setdefault((gap["role"], gap["ptype"]), []).append(gap["doctype"])
    for (role, ptype), doctypes in sorted(
        grouped.items(), key=lambda item: (item[0][0], list(_NOTICE_LINES).index(item[0][1]))
    ):
        names = sorted(doctypes)
        listed = names[0] if len(names) == 1 else _("{0} or {1}").format(", ".join(names[:-1]), names[-1])
        lines.append(_(_NOTICE_LINES[ptype]).format(role=role, doctypes=listed))
    if gaps["unchecked"]:
        lines.append(_("Not checked: {0}.").format(", ".join(gaps["unchecked"])))
    return lines
