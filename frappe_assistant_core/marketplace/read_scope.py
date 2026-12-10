# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""What a page manifest's names reach on this site, beyond what the names themselves say.

The bridge checks a read by the name it declares. A report's name says nothing of the doctype it
reads, and a Script or Query Report runs its own code, so a declared report is judged here by its
``ref_doctype`` and type. Frappe finds a doctype or report whatever the case of its name, so a name
must be the record's own.
"""

import frappe
from frappe import _

from frappe_assistant_core.marketplace.manifest import is_denied

# Report types that run their own code or SQL and may read any table.
CODE_REPORT_TYPES = ("Script Report", "Query Report")


def _canonical(doctype: str, name: str) -> str | None:
    return frappe.db.get_value(doctype, name, "name")


def _name_problems(name: str, reads: list[str]) -> list[str]:
    problems = []
    doctype = _canonical("DocType", name)
    if doctype and doctype != name:
        problems.append(_("{0} must be written as {1}.").format(name, doctype))
    report = frappe.db.get_value("Report", name, ["name", "ref_doctype", "report_type"], as_dict=True)
    if not report:
        return problems
    if report.name != name:
        problems.append(_("{0} must be written as {1}.").format(name, report.name))
    elif is_denied(report.ref_doctype):
        problems.append(
            _("The report {0} reads {1}, which no page may read.").format(name, report.ref_doctype)
        )
    elif report.report_type in CODE_REPORT_TYPES and report.ref_doctype not in reads:
        problems.append(
            _("The report {0} runs its own code, so the page must also declare {1} in its reads.").format(
                name, report.ref_doctype or _("its doctype")
            )
        )
    return problems


def read_scope_problems(manifest: dict) -> list[str]:
    """Plain sentences for each declared read or write that reaches more than it names here."""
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
