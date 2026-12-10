# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""What a page manifest's names reach on this site, beyond what the names themselves say.

The bridge checks a read by the name it declares. A report's name says nothing of the doctype it
reads, and a Script or Query Report runs its own code, so a declared report is judged here by its
``ref_doctype`` and type. Frappe finds a doctype or report whatever the case of its name, so a name
must be the record's own.

A child table is refused outright: Frappe's ``set_value`` and ``delete`` on a child row load and
save its parent (frappe/client.py), so a write to ``User Role Profile`` changes a User. The bridge
cannot see doctype meta, so this server check is the control.
"""

import frappe
from frappe import _

from frappe_assistant_core.marketplace.manifest import is_denied

# Report types that run their own code or SQL and may read any table.
CODE_REPORT_TYPES = ("Script Report", "Query Report")
# Frappe runs a Custom Report by running its reference_report, which may be a Custom Report too
# (frappe/desk/query_report.py get_reference_report).
CUSTOM_REPORT = "Custom Report"
REPORT_FIELDS = ["name", "ref_doctype", "report_type", "reference_report", "json"]


def _canonical(doctype: str, name: str) -> str | None:
    return frappe.db.get_value(doctype, name, "name")


def _report(name: str | None):
    return frappe.db.get_value("Report", name, REPORT_FIELDS, as_dict=True) if name else None


def _custom_column_doctypes(report) -> list:
    """Doctypes a Custom Report's saved columns read through a link (add_custom_column_data)."""
    try:
        data = frappe.parse_json(report.json) if report.json else {}
    except ValueError:
        return [None]
    columns = data.get("columns") if isinstance(data, dict) else None
    return [
        column.get("doctype")
        for column in columns or []
        if isinstance(column, dict) and column.get("doctype")
    ]


def _chain_problems(declared: str, report, reads: list[str]) -> list[str]:
    """Problems with ``report`` and every report it runs, following Custom Reports to the end."""
    seen: set[str] = set()
    while True:
        if is_denied(report.ref_doctype):
            return [
                _("The report {0} reads {1}, which no page may read.").format(declared, report.ref_doctype)
            ]
        if report.report_type != CUSTOM_REPORT:
            break
        for doctype in _custom_column_doctypes(report):
            if is_denied(doctype) or doctype not in reads:
                return [
                    _(
                        "The report {0} adds columns from {1}, which the page must declare in its reads."
                    ).format(declared, doctype or _("an unreadable layout"))
                ]
        seen.add(report.name)
        report = _report(report.reference_report)
        if not report or report.name in seen:
            return [
                _("The report {0} runs a report that is missing or loops back to itself.").format(declared)
            ]
    if report.report_type in CODE_REPORT_TYPES and report.ref_doctype not in reads:
        return [
            _("The report {0} runs its own code, so the page must also declare {1} in its reads.").format(
                declared, report.ref_doctype or _("its doctype")
            )
        ]
    return []


def _name_problems(name: str, reads: list[str]) -> list[str]:
    if is_denied(name):
        return [_("{0} is a doctype no page may read or change.").format(name)]
    if frappe.db.get_value("DocType", name, "istable"):
        message = _("{0} is a child table. A page may not read or change one directly.")
        return [message.format(name)]
    problems = []
    doctype = _canonical("DocType", name)
    if doctype and doctype != name:
        problems.append(_("{0} must be written as {1}.").format(name, doctype))
    report = _report(name)
    if not report:
        return problems
    if report.name != name:
        return [*problems, _("{0} must be written as {1}.").format(name, report.name)]
    return problems + _chain_problems(name, report, reads)


def read_scope_problems(manifest: dict) -> list[str]:
    """Plain sentences for each declared read or write that reaches more than it names here.

    Run at install, update, rollback and on every serve, so a page installed before a rule was
    added is refused too.
    """
    reads = [name for name in manifest.get("reads") or [] if isinstance(name, str)]
    names = reads + [
        rule.get("doctype")
        for rule in manifest.get("writes") or []
        if isinstance(rule, dict) and isinstance(rule.get("doctype"), str)
    ]
    problems: list[str] = []
    for name in dict.fromkeys(names):
        problems += _name_problems(name, reads)
    return list(dict.fromkeys(problems))


def metadata_read_scope_problems(metadata: dict) -> list[str]:
    """read_scope_problems for every page of a pack's metadata, each said once."""
    problems: list[str] = []
    for page in metadata.get("pages") or []:
        problems += read_scope_problems(page.get("manifest") or {})
    return list(dict.fromkeys(problems))
