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

# How to Use import_opening_stock

## Overview

Creates and submits the checked opening stock, after the user approves: Stock Reconciliations with purpose
Opening Stock, up to 1,000 rows each, each all or nothing. Use it only after `dry_run_import` said the sheet
is ready, and only when the user asks to import.

## Parameters

Pass exactly what the last check reported, so the approval card shows it: `session`, `company`,
`posting_date`, `rows` (the check's `ready`), `total_qty` and `total_value` (from the check's
`opening_stock`). If they differ from the check, nothing is created.

## The reply

- `documents`: the Stock Reconciliations made.
- `warehouses`: per warehouse, the file's quantity and value next to ERPNext's (from the stock ledger) and the
  difference. The file's value is the file's own, so what rounding the rate changed shows as a difference.
  `differences` lists the warehouses that don't match. Show this table.
- `pending`: documents ERPNext is still submitting in the background (more than 100 rows). Call again later
  with the same values: nothing is created twice. A document is `pending` while its submit waits in the
  queue or runs; it fails only when ERPNext says the submit failed, or after two hours out of the queue.
- `failed_documents`: drafts ERPNext never submitted (its background submit failed, and it left them as
  drafts). The session is then Failed or Partially Completed. Check the sheet again with `dry_run_import` and
  call this again: it deletes those drafts first, so the same stock can't be brought in twice. Tell the user.
- `reposting`: ERPNext is still recalculating stock values; say values can still change.
- `accounting`: which account was posted, or that perpetual inventory is off.

## Large sheets

A sheet of more than 1,000 rows (more than one document) is made by a background job, and the call
returns `Importing` at once: call again with the same values to follow it. If the job stops, the documents
it made stay in; check the sheet again with `dry_run_import` to import the rest.

## When it stops

- A chunk ERPNext refuses is rolled back whole and its reason is given. Earlier chunks stay in. Fix the cause,
  call `dry_run_import` (it shows the rows already in as `imported` and checks only the rest), then call this
  again with that check's values.
- If stock moved after the check, it refuses: check again first.
- While ERPNext is still submitting a document from an earlier try (`pending`), it refuses: wait, then call
  again, so the same stock can't be brought in twice.

## Things to tell the user

- Opening stock **sets** the balance. Items that already had stock in that warehouse were refused by the check.
- With perpetual inventory on, the stock value is posted against the Temporary Opening account, which the opening balances (trial balance) import clears later. With it off, opening stock posts no ledger entry: the Stock accounts' balances come in with the trial balance.
