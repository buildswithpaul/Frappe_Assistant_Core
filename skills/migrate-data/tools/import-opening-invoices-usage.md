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

# How to Use import_opening_invoices

## Overview

Creates and submits the checked opening invoices after the user approves, one invoice per row, each
all or nothing. Use it only after `dry_run_import` said the sheet is ready, and only when the user
asks to import. Called again with the same values, it creates nothing more and reports.

## Parameters

Pass exactly what the last check reported under `opening_invoices`, so the approval card shows it:
`session`, `company`, `invoice_type`, `rows` (the check's `ready`) and `total_amount`.

## The reply

- `status`: Completed, Partially Completed (some rows refused), Failed, or Importing.
- `invoice_type`, `doctype`, `invoices`: what was made and how many invoices are submitted.
- `totals`: per party type, `file` (the whole file's total, every invoice row, read from the file
  now), `imported` (the file's amount for the rows imported), `erpnext` (the total of the invoices
  made), `difference` (`erpnext` against `imported`), `not_imported` (`file` less `imported`: rows
  left out, refused or not imported yet) and `outstanding_now` (what is still owed today). Show this.
  A payment after go-live lowers only `outstanding_now`: it is not a difference.
- `differences`: each row whose invoice's total differs from the file (row, invoice, party, file and
  ERPNext amounts). At most 50 are listed; `differences_count` is the full number.
- `no_longer_submitted` (with `no_longer_submitted_count`): invoices made earlier that have since
  been cancelled or deleted. Tell the user.
- `failed`: rows ERPNext refused, grouped by its message, with their amount.
- `left_out`: rows the user left out, with the reason.
- `message`: a sentence to relay.
- `progress`: only while Importing.

## Large imports

More than 100 invoices run in a background job and the call returns Importing at once. Call again
with the same values to follow `progress`: nothing is created twice. If the background import
stopped (the reply says so, with the reason), what it made is in; check the file again with
`dry_run_import` to import the rest (rows already in show as already imported), then call this again
with that check's values.

## When it stops

- Rows ERPNext refuses are reported and the others still go in. Fix them (in the file, or with
  `dry_run_import`'s fixes), check again, then import again with the new check's values.
- If the sheet changed after the check, it refuses: check again first.

## Things to tell the user

- The totals, and that every invoice matches, or which rows differ.
- Credit notes, advances and foreign-currency parties aren't brought in here.
- Opening invoices post against the Temporary Opening account; the offsetting opening balances are
  posted separately.
