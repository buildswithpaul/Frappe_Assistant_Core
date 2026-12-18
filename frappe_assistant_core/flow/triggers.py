# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2026 Paul Clinton
# AGPL-3.0 License

"""FAC's triggers in Flow (#35742). Each runs on FAC's Follow-ups agent, whose tools only read
and assign a ToDo (flow/followups.py): a person sends or fixes. Every run spends model credits,
so none runs until a System Manager switches it on in FAC Chat Settings. FAC Chat Settings calls
this module on every site, so Flow is imported inside the functions that need it."""

import frappe
from frappe import _

from frappe_assistant_core.flow import flow_installed

OVERDUE_INVOICES = "flow_overdue_invoices"
STOCK_EXCEPTIONS = "flow_stock_exceptions"
RUN_AS = "flow_triggers_run_as"
# What each trigger reads, with the permissions of whoever switches it on.
READS = {OVERDUE_INVOICES: ("Sales Invoice",), STOCK_EXCEPTIONS: ("Bin", "Item")}
SWITCHES = tuple(READS)
AGENT = "Follow-ups"

OVERDUE_INVOICES_PROMPT = (
    "Call overdue_invoices. For each customer it returns, call assign_follow_up with that customer's "
    "invoice and a short, polite reminder about their overdue invoices that a colleague can send. "
    "If it returns nothing, stop."
)
STOCK_EXCEPTIONS_PROMPT = (
    "Call stock_exceptions. If it returns anything, call assign_stock_exceptions once with a one-line "
    "summary of what needs attention first. If it returns nothing, stop."
)


def flow_triggers() -> list:
    """The flow_triggers hook: the triggers switched on. Flow deletes the ones left out."""
    from frappe.flow.lib.trigger import Trigger

    if "erpnext" not in frappe.get_installed_apps():
        return []
    switched = frappe.db.get_singles_dict("FAC Chat Settings", cast=True)
    # Never Flow's default of Administrator: only as the System Manager who switched it on.
    if not switched.get(RUN_AS):
        return []
    triggers = []
    if switched.get(OVERDUE_INVOICES):
        triggers.append(
            Trigger(
                title="Overdue Invoice Follow-up",
                agent=AGENT,
                prompt=OVERDUE_INVOICES_PROMPT,
                cron="0 9 * * 1-5",
                run_as=switched[RUN_AS],
            )
        )
    if switched.get(STOCK_EXCEPTIONS):
        triggers.append(
            Trigger(
                title="Daily Stock Exceptions",
                agent=AGENT,
                prompt=STOCK_EXCEPTIONS_PROMPT,
                cron="0 8 * * *",
                run_as=switched[RUN_AS],
            )
        )
    return triggers


def before_save(settings) -> None:
    """A trigger switched on runs as the System Manager who switched it on."""
    before = settings.get_doc_before_save()
    switched_on = [field for field in SWITCHES if settings.get(field) and not (before and before.get(field))]
    if not switched_on:
        return
    if not flow_installed() or "erpnext" not in frappe.get_installed_apps():
        frappe.throw(_("Flow triggers need Frappe Flow (v16.60 or later) and ERPNext on this site."))
    for field in switched_on:
        for doctype in READS[field]:
            if not frappe.has_permission(doctype, "read"):
                frappe.throw(
                    _("{0} reads {1} as you, and you can't read {1}.").format(
                        _(settings.meta.get_label(field)), _(doctype)
                    )
                )
    settings.set(RUN_AS, frappe.session.user)


def on_update(settings) -> None:
    """Put a switched trigger in Flow, or take it out, at once rather than at the next migrate."""
    if not flow_installed() or not any(settings.has_value_changed(field) for field in SWITCHES):
        return
    from frappe.flow.lib.trigger import sync_triggers

    sync_triggers()
    if any(settings.get(field) for field in SWITCHES) and not frappe.db.exists(
        "Flow Agent", f"frappe_assistant_core/{AGENT}"
    ):
        frappe.msgprint(_("Flow has no model yet, so the trigger starts once it has one."), alert=True)
