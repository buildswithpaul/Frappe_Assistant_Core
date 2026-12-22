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
AGENT_DOC = f"frappe_assistant_core/{AGENT}"

OVERDUE_INVOICES_PROMPT = (
    "Call overdue_invoices. For each customer it returns, call assign_follow_up with that customer's "
    "invoice and a short, polite reminder about their overdue invoices that a colleague can send. "
    "If it returns nothing, stop."
)
STOCK_EXCEPTIONS_PROMPT = (
    "Call stock_exceptions. If it returns anything, call assign_stock_exceptions once with a one-line "
    "summary of what needs attention first. If it returns nothing, stop."
)


def switched_on(settings: dict) -> list[str]:
    """The trigger switches that are on, in `settings` (FAC Chat Settings as a dict)."""
    return [field for field in SWITCHES if settings.get(field)]


def switches() -> dict[str, bool]:
    """Each trigger switch and whether it is on, for FAC Chat's Flow page. Empty without
    ERPNext, which both triggers read."""
    if "erpnext" not in frappe.get_installed_apps():
        return {}
    settings = frappe.db.get_singles_dict("FAC Chat Settings", cast=True)
    return {field: bool(settings.get(field)) for field in SWITCHES}


@frappe.whitelist(methods=["POST"])
def set_flow_trigger(trigger: str, enabled: bool) -> dict[str, bool]:
    """FAC Chat's Flow page switches a trigger. The settings document is saved, so the checks
    below run and Flow changes at once, as from FAC Chat Settings in Desk."""
    frappe.only_for("System Manager")
    if trigger not in SWITCHES:
        frappe.throw(_("There is no Flow trigger called {0}.").format(trigger))
    settings = frappe.get_doc("FAC Chat Settings")
    settings.set(trigger, int(enabled))
    settings.save()
    return switches()


def follow_ups_wanted() -> bool:
    """Whether the Follow-ups agent has any use: a trigger is switched on."""
    return bool(switched_on(frappe.db.get_singles_dict("FAC Chat Settings", cast=True)))


def set_follow_ups_enabled(enabled: bool) -> None:
    """Enable or disable FAC's Follow-ups agent where it exists. Flow never removes an agent its
    app stops declaring, and sessions and runs keep pointing at it, so it is disabled, not deleted."""
    current = frappe.db.get_value("Flow Agent", AGENT_DOC, "enabled") if flow_installed() else None
    if current is not None and bool(current) != enabled:
        frappe.db.set_value("Flow Agent", AGENT_DOC, "enabled", int(enabled))


def retire_follow_ups() -> None:
    """after_migrate: an agent installed before Follow-ups became opt-in goes out of the picker
    unless a trigger is on. Never enables, so a desk admin's own disable stands."""
    if flow_installed() and not follow_ups_wanted():
        set_follow_ups_enabled(False)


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
    on = switched_on(switched)
    if OVERDUE_INVOICES in on:
        triggers.append(
            Trigger(
                title="Overdue Invoice Follow-up",
                agent=AGENT,
                prompt=OVERDUE_INVOICES_PROMPT,
                cron="0 9 * * 1-5",
                run_as=switched[RUN_AS],
            )
        )
    if STOCK_EXCEPTIONS in on:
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
    """Put a switched trigger and the agent it runs on in Flow, or take them out, at once rather
    than at the next migrate."""
    if not flow_installed() or not any(settings.has_value_changed(field) for field in SWITCHES):
        return
    from frappe.flow.lib.agent import sync_agents
    from frappe.flow.lib.trigger import sync_triggers

    wanted = follow_ups_wanted()
    # The agent first: a trigger names it, and is skipped until it exists.
    sync_agents()
    set_follow_ups_enabled(wanted)
    sync_triggers()
    if wanted and not frappe.db.exists("Flow Agent", AGENT_DOC):
        frappe.msgprint(_("Flow has no model yet, so the trigger starts once it has one."), alert=True)
