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
cannot see doctype meta, so this server check is the control. For the same reason a declared
write may not name a Table field whose rows are denied, and a write that declares no fields (a
whole record) may not reach a doctype that has one.

A named denylist always misses something, so every doctype of Frappe's own system modules is
denied as well, apart from the few ordinary records on ``MODULE_ALLOWLIST``.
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
# Frappe modules (v15 and v16) whose doctypes run code, hold settings or credentials, decide access,
# or send data out. Contacts and Geo are ordinary business data and stay readable.
DENIED_MODULES = frozenset(
    {
        "Core",
        "Custom",
        "Desk",
        "Email",
        "Integrations",
        "Website",
        "Automation",
        "Workflow",
        "Printing",
        "Social",
        "System",
        "Build",
        "Data",
        "Users",
        "Studio",
        "Flow",
    }
)
# Keep this tiny: each name is an everyday record in a denied module that pages are built around.
MODULE_ALLOWLIST = frozenset({"ToDo", "Note", "Event"})
TABLE_FIELDTYPES = ("Table", "Table MultiSelect")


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
        if denied_here(report.ref_doctype):
            return [
                _("The report {0} reads {1}, which no page may read.").format(declared, report.ref_doctype)
            ]
        if report.report_type != CUSTOM_REPORT:
            break
        for doctype in _custom_column_doctypes(report):
            if denied_here(doctype) or doctype not in reads:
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


def _module_denied(doctype: str | None) -> str | None:
    """The system module that denies ``doctype``, or None."""
    if not doctype or doctype in MODULE_ALLOWLIST:
        return None
    module = frappe.db.get_value("DocType", doctype, "module")
    return module if module in DENIED_MODULES else None


def denied_here(doctype: str | None) -> bool:
    """is_denied, widened by this site's meta: a doctype of a denied system module."""
    return is_denied(doctype) or bool(_module_denied(doctype))


def _name_problems(name: str, reads: list[str]) -> list[str]:
    if is_denied(name):
        return [_("{0} is a doctype no page may read or change.").format(name)]
    doctype = _canonical("DocType", name)
    if doctype and doctype != name:
        return [_("{0} must be written as {1}.").format(name, doctype)]
    if doctype and frappe.db.get_value("DocType", doctype, "istable"):
        message = _("{0} is a child table. A page may not read or change one directly.")
        return [message.format(name)]
    module = _module_denied(doctype)
    if module:
        return [_("{0} belongs to the {1} module, which no page may read or change.").format(name, module)]
    report = _report(name)
    if not report:
        return []
    if report.name != name:
        return [_("{0} must be written as {1}.").format(name, report.name)]
    return _chain_problems(name, report, reads)


def _denied_tables(doctype: str) -> dict[str, str]:
    """{fieldname: row doctype} of the doctype's Table fields whose rows no page may write."""
    if not frappe.db.exists("DocType", doctype):
        return {}
    return {
        df.fieldname: df.options
        for df in frappe.get_meta(doctype).fields
        if df.fieldtype in TABLE_FIELDTYPES and denied_here(df.options)
    }


def _write_problems(rule: dict) -> list[str]:
    """A write that sets a list on a Table field rewrites those child rows through the parent."""
    doctype = rule["doctype"]
    fields = [field for field in rule.get("fields") or [] if isinstance(field, str)]
    tables = _denied_tables(doctype)
    named = [field for field in fields if field in tables] if fields else list(tables)
    return [
        _("{0}.{1} holds {2} rows, which no page may change.").format(doctype, field, tables[field])
        for field in named
    ]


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
    for rule in manifest.get("writes") or []:
        if isinstance(rule, dict) and isinstance(rule.get("doctype"), str):
            problems += _write_problems(rule)
    return list(dict.fromkeys(problems))


def metadata_read_scope_problems(metadata: dict) -> list[str]:
    """read_scope_problems for every page of a pack's metadata, each said once."""
    problems: list[str] = []
    for page in metadata.get("pages") or []:
        problems += read_scope_problems(page.get("manifest") or {})
    return list(dict.fromkeys(problems))
