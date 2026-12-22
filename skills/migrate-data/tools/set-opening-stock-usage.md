> **In Flow.** This comes from Frappe Assistant Core (FAC) and names FAC's tools. Where you have
> them, use Flow's own: `list_documents` and `get_document` are `read_records`; `create_document` is
> `create`; `update_document` is `update`; `delete_document` is `delete`; `get_doctype_info` is
> `describe`; `generate_report` is `run_report`; `document_action` and `run_workflow` are
> `run_action`; `run_python_code` and `run_database_query` are `execute`. FAC's import tools are
> `frappe_assistant_core__<name>`; without them, hand the work to the `frappe_assistant_core/FAC` agent with `subagent`,
> and continue it by its `subagent_id`; if you can't, tell the user to open a chat with that agent.
> `get_skill("<name>-usage")` is `load_skill("frappe_assistant_core/migrate-data", file="tools/<name>-usage.md")`,
> any other `get_skill("<name>")` is `load_skill("frappe_assistant_core/<name>")`; skip one this site doesn't have.
> Without `generate_document`, give links instead of a PDF. Where it says `ask_user` or an approval
> card, ask in plain text and wait, or rely on Flow's own approval.

# How to Use set_opening_stock

## Overview

Opening stock is the stock on hand on the cut-off date, carried over from the old system. It goes into
ERPNext as a **Stock Reconciliation with purpose Opening Stock**, never a Stock Entry, so it posts against
the opening account and not an expense. Use this tool, not `set_column_mapping`, for a stock sheet.
It writes no business data.

## Before calling

1. `start_import_session` with the file (`file_id`).
2. Ask the user **which company** and **the cut-off date** (the last day in the old system). Don't guess the date.
   In a migration plan, take both from `plan_migration`'s `opening_setup` (asked once there).
3. Items and warehouses must exist first. If they don't, import them first.

## Parameters

| Parameter | Required | Description |
|---|---|---|
| `session` | Yes | The import session id |
| `company` | Yes | The company the stock belongs to (one company per session) |
| `posting_date` | Yes | Cut-off date, `YYYY-MM-DD`; must be in one of the company's fiscal years |
| `posting_time` | No | Default `23:59:59`, the end of the cut-off day |
| `difference_account` | No | Default: the company's Temporary Opening account. Must be a Balance Sheet account |
| `columns` | Yes | File column header → one of `item_code`, `warehouse`, `qty`, `valuation_rate`, `amount`, `uom`, `batch_no`, `serial_no`, `expiry_date` |

Item, warehouse and quantity are required, plus a rate or a value (`amount`; the rate is worked out from it).
Map `uom` when the file counts in another unit than the item's stock unit: it is converted.

## Who can use it

The user needs Create and Submit on Stock Reconciliation (usually a Stock Manager) and to own the session.

## Next

`dry_run_import(session)`: every row is checked, nothing is written. Then fix what it finds, and
`import_opening_stock`.
