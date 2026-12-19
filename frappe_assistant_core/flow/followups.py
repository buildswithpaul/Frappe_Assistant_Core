# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2026 Paul Clinton
# AGPL-3.0 License

"""The Follow-ups agent's tools (#35742), the only tools FAC's triggers run with. A trigger's
chat approves every call by itself and runs as a System Manager, so what a run can do is fixed
here, not in its prompt: it reads overdue invoices and stock exceptions, and assigns one ToDo,
to a person this code chooses, on a record this code chooses. The tables in a ToDo are written
here too; the model writes only the summary and the suggested reminder. Flow imports this module
only on a site that has Flow."""

from collections import defaultdict

import frappe
from frappe import _
from frappe.desk.form.assign_to import add as assign
from frappe.flow.lib.tool import ToolContext, tool
from frappe.utils import date_diff, escape_html, fmt_money, today

OVERDUE_PREFIX = "Overdue invoice follow-up:"
STOCK_PREFIX = "Daily stock exceptions:"
# One run's work, so a site with a long backlog spends a bounded amount per run.
MAX_CUSTOMERS = 25
MAX_STOCK_ROWS = 100


@tool
def overdue_invoices(*, ctx: ToolContext) -> list[dict]:
    """Customers with overdue sales invoices and no open follow-up yet, oldest first. For each,
    call assign_follow_up with its `invoice` and a short, polite reminder the person can send."""
    return [
        {
            "customer": group["customer_name"],
            "invoice": group["invoices"][0].name,
            "invoices": [
                {
                    "invoice": row.name,
                    "due_date": str(row.due_date),
                    "days_overdue": date_diff(today(), row.due_date),
                    "outstanding": fmt_money(row.outstanding_amount, currency=row.currency),
                }
                for row in group["invoices"]
            ],
        }
        for group in _overdue_without_follow_up()
    ]


def _follow_up_question(arguments: dict) -> str:
    """The approval card in words: the arguments as JSON are unreadable to the person approving."""
    question = _("Assign a follow-up of overdue invoice {0} to a person? Nothing is sent to the customer.")
    reminder = arguments.get("reminder") or ""
    return f"{question.format(arguments.get('invoice'))}\n\n{_('Suggested reminder')}:\n{reminder}"


def _stock_question(arguments: dict) -> str:
    question = _("Assign today's stock exceptions to you as a ToDo?")
    return f"{question}\n\n{arguments.get('summary') or ''}"


@tool(requires_confirmation=True, confirm_prompt=_follow_up_question)
def assign_follow_up(invoice: str, reminder: str, *, ctx: ToolContext) -> str:
    """Assign the follow-up of the customer whose oldest overdue invoice is `invoice`, with
    `reminder` as the suggested message. Nothing is sent to the customer."""
    group = next((g for g in _overdue_without_follow_up() if g["invoices"][0].name == invoice), None)
    if not group:
        frappe.throw(
            _("{0} is not the oldest overdue invoice of a customer without a follow-up.").format(invoice)
        )
    person = _person(group["invoices"])
    assign(
        {
            "assign_to": [person],
            "doctype": "Sales Invoice",
            "name": invoice,
            "description": f"<p>{OVERDUE_PREFIX} {escape_html(group['customer_name'])}</p>"
            + _table(
                (_("Invoice"), _("Due"), _("Days overdue"), _("Outstanding")),
                [
                    (
                        row.name,
                        row.due_date,
                        date_diff(today(), row.due_date),
                        fmt_money(row.outstanding_amount, currency=row.currency),
                    )
                    for row in group["invoices"]
                ],
            )
            + f"<p>{_('Total')}: {escape_html(_totals(group['invoices']))}</p>"
            + f"<p>{_('Suggested reminder')}:</p><p>{_paragraphs(reminder)}</p>",
        }
    )
    return _("Assigned to {0}.").format(person)


@tool
def stock_exceptions(*, ctx: ToolContext) -> list[dict]:
    """Negative stock, then items at or below their reorder level in a warehouse. If there are
    any, call assign_stock_exceptions with a one-line summary."""
    return _stock_exceptions()


@tool(requires_confirmation=True, confirm_prompt=_stock_question)
def assign_stock_exceptions(summary: str, *, ctx: ToolContext) -> str:
    """Assign today's stock exceptions, with `summary` above their table, to the person the
    trigger runs as."""
    rows = _stock_exceptions()
    if not rows:
        return _("There are no stock exceptions today, so nothing was assigned.")
    frappe.get_doc(
        {
            "doctype": "ToDo",
            "allocated_to": frappe.session.user,
            "description": f"<p>{STOCK_PREFIX} {_paragraphs(summary)}</p>"
            + _table(
                (_("Item"), _("Warehouse"), _("Quantity"), _("Reorder level")),
                [(r["item"], r["warehouse"], r["quantity"], r.get("reorder_level", "")) for r in rows],
            ),
        }
    ).insert()
    return _("Assigned to {0}.").format(frappe.session.user)


def _overdue_without_follow_up() -> list[dict]:
    invoices = frappe.get_list(
        "Sales Invoice",
        filters={"docstatus": 1, "outstanding_amount": [">", 0], "due_date": ["<", today()]},
        fields=[
            "name",
            "company",
            "customer",
            "customer_name",
            "due_date",
            "outstanding_amount",
            "currency",
            "owner",
        ],
        order_by="due_date asc",
        limit=2000,
    )
    followed_up = set(
        frappe.get_all(
            "ToDo",
            filters={
                "status": "Open",
                "reference_type": "Sales Invoice",
                "reference_name": ["in", [row.name for row in invoices] or [""]],
                "description": ["like", f"%{OVERDUE_PREFIX}%"],
                # Only the trigger's own: anyone can write a ToDo with that text on an invoice.
                "owner": frappe.session.user,
            },
            pluck="reference_name",
        )
    )
    # One follow-up per customer of each company: a company's invoices are never shown in another's.
    by_customer = defaultdict(list)
    for row in invoices:
        by_customer[(row.company, row.customer)].append(row)
    groups = [
        {"customer_name": rows[0].customer_name or customer, "invoices": rows}
        for (_company, customer), rows in by_customer.items()
        if not any(row.name in followed_up for row in rows)
    ]
    return groups[:MAX_CUSTOMERS]


def _stock_exceptions() -> list[dict]:
    negative = frappe.get_list(
        "Bin",
        filters={"actual_qty": ["<", 0]},
        fields=["item_code", "warehouse", "actual_qty"],
        order_by="actual_qty asc",
        limit=MAX_STOCK_ROWS,
    )
    rows = [{"item": b.item_code, "warehouse": b.warehouse, "quantity": b.actual_qty} for b in negative]
    levels = frappe.get_list(
        "Item Reorder",
        parent_doctype="Item",
        filters={"warehouse_reorder_level": [">", 0]},
        fields=["parent", "warehouse", "warehouse_reorder_level"],
        limit=MAX_STOCK_ROWS,
    )
    projected = {
        (b.item_code, b.warehouse): b.projected_qty
        for b in frappe.get_list(
            "Bin",
            filters={"item_code": ["in", [level.parent for level in levels] or [""]]},
            fields=["item_code", "warehouse", "projected_qty"],
        )
    }
    for level in levels:
        quantity = projected.get((level.parent, level.warehouse), 0)
        if quantity <= level.warehouse_reorder_level:
            rows.append(
                {
                    "item": level.parent,
                    "warehouse": level.warehouse,
                    "quantity": quantity,
                    "reorder_level": level.warehouse_reorder_level,
                }
            )
    return rows[:MAX_STOCK_ROWS]


def _person(invoices) -> str:
    """Whoever made the oldest invoice, if they still work in the desk and may read every invoice
    the follow-up lists; else the person the trigger runs as, who read them all. So the ToDo shows
    no one an invoice they can't open, and assigning never shares one with them."""
    owner = invoices[0].owner
    if owner in ("Administrator", "Guest") or not frappe.db.get_value(
        "User", {"name": owner, "enabled": 1, "user_type": "System User"}
    ):
        return frappe.session.user
    if all(frappe.has_permission("Sales Invoice", "read", doc=row.name, user=owner) for row in invoices):
        return owner
    return frappe.session.user


def _totals(invoices) -> str:
    totals = defaultdict(float)
    for row in invoices:
        totals[row.currency] += row.outstanding_amount
    return ", ".join(fmt_money(amount, currency=currency) for currency, amount in totals.items())


def _table(headers: tuple, rows: list[tuple]) -> str:
    """The headings are a bold first row: Desk's editor has no header cells, and merges them into
    one. A line a row and a cell: Desk titles a ToDo with its text, and the cells' words would run
    into the line above and each other."""
    head = [f"<td><strong>{escape_html(str(h))}</strong></td>" for h in headers]
    body = [[f"<td>{escape_html(str(c))}</td>" for c in row] for row in rows]
    lines = ["<tr>" + "\n".join(cells) + "</tr>" for cells in (head, *body)]
    return "<table><tbody>\n" + "\n".join(lines) + "\n</tbody></table>"


def _paragraphs(text: str) -> str:
    """The model's text as written: escaped, never HTML."""
    return "<br>".join(escape_html(line) for line in (text or "").strip().splitlines())
