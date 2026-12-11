# How to Use update_document

## Overview

The `update_document` tool modifies field values on an existing Frappe document. Only include fields that need to change. Supports both top-level scalar fields and child-table rows.

Records installed from a marketplace pack (a `FAC Page`, `FAC Skill` or `Prompt Template` with a `marketplace_pack`) are read-only: their content can't be changed. Copy one with `copy_marketplace_record` and edit the copy instead.

## Parameters

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `doctype` | string | **Yes**, except with `documents` | Exact **parent** DocType name (e.g., `Sales Order`, not `Sales Order Item`) |
| `name` | string | One of `name`/`names`/`records` | Document name/ID to update |
| `names` | array | One of `name`/`names`/`records` | Several documents of this DocType that all get the same `data` |
| `records` | array | One of `name`/`names`/`records` | Several documents of this DocType, each `{"name": ..., "data": {...}}`, for different changes |
| `mode` | string | No | For `names`/`records`: `all_or_nothing` (default) or `continue` |
| `data` | object | With `name` or `names` | Only the fields to change. For child tables, pass a list of row dicts under the table fieldname; a Table MultiSelect also takes its link values |
| `edits` | array | No | With `name` only: small changes to a long text or code field, each `{"field", "find", "replace"}` (see [Small edits to long text and code](#small-edits-to-long-text-and-code)) |
| `documents` | array | Instead of all the above | Records of several DocTypes: a list of `{doctype, name, data}`, up to 100, all updated or none. See **Several records at once** |
| `validate_only` | boolean | No | `true` checks the change without saving it (see [Checking a change without saving](#checking-a-change-without-saving)) |

## Response Format

```json
{
  "success": true,
  "result": {
    "success": true,
    "name": "ckot534a7s",
    "doctype": "ToDo",
    "updated_fields": ["priority", "description"],
    "docstatus": 0,
    "state_description": "Draft",
    "workflow_state": null,
    "message": "ToDo 'ckot534a7s' updated successfully",
    "can_submit": true,
    "next_steps": [
      "Document remains in draft state",
      "You can continue updating this document",
      "Submit permission: Available"
    ]
  }
}
```

The response confirms which fields were updated and shows the document's current state. For a `FAC Page` it also returns `page_url`, the `/app/fac-pages/<name>` link (a personal page's name is its slug plus an owner tag) where the page opens (`url` stays the form).

## Updating child-table rows

Always update child rows by calling `update_document` on the **parent** document and passing the child rows under the table fieldname. The tool refuses direct calls on child-table doctypes (see [Edge Cases](#edge-cases)).

The tool picks **patch mode** or **replace mode** automatically based on whether any input row carries a `name` key.

### Patch mode — when any input row has a `name`

Used to surgically edit specific rows. Behaviour per row:

- Row has `name` → **update**: matched row's named fields are overwritten, untouched fields preserved.
- Row has `name` and `"_delete": true` → **remove**: the row is deleted from the table.
- Row has no `name` → **append**: a new row is added to the end.
- Existing rows whose `name` is **not mentioned** in the input → **left untouched**.

```json
{
  "doctype": "Sales Order",
  "name": "SO-0001",
  "data": {
    "items": [
      {"name": "abc-123", "qty": 5},
      {"name": "abc-456", "rate": 250},
      {"item_code": "NEW-SKU", "qty": 1, "rate": 100},
      {"name": "abc-789", "_delete": true}
    ]
  }
}
```

This: changes qty on row `abc-123`, changes rate on row `abc-456`, appends a new row, deletes row `abc-789`. Any other rows on the SO are left alone.

### Replace mode — when no input row has a `name`

Clears the child table and re-fills it with the rows you supply. Use this for first-time population or a deliberate "wipe and refill". Be careful: rows you omit are lost.

```json
{
  "doctype": "Sales Order",
  "name": "SO-0001",
  "data": {
    "items": [
      {"item_code": "SKU-A", "qty": 2, "rate": 100},
      {"item_code": "SKU-B", "qty": 1, "rate": 250}
    ]
  }
}
```

### Table MultiSelect fields

Both modes work the same way. A bare value is a new row whose `link_field` (see `get_doctype_info`) holds that value.

- Replace: `{"user_group_members": ["jane@example.com", "raj@example.com"]}` sets exactly those two.
- Patch: `{"user_group_members": [{"name": "<existing row>"}, "raj@example.com"]}` keeps the named row and adds Raj. `{"name": "<row>", "_delete": true}` removes one.

### Why call on the parent, not the child

ERPNext (and Frappe in general) computes derived fields — row `amount`, parent `total`, `total_qty`, `grand_total`, taxes, etc. — inside the parent doc's `validate()` pipeline. Calling `update_document` directly on a child-table doctype like `Sales Order Item` saves the row in isolation and **bypasses that pipeline**, leaving the row's `amount` and the parent's totals stale. The tool detects this and refuses.

## Updating many records

For one record send only `name` and `data`. Empty `names`, `records` or `name` (`[]`, `""`, `null`) count as not sent, and `names: [name]` with the same `name` is one record, so a model that fills every schema key still gets a single update. Two forms with real values are refused: "Pass 'name' for one record or 'names' or 'records' for several; omit the other."

Same change to every record:

```json
{"doctype": "ToDo", "names": ["abc123", "def456"], "data": {"status": "Closed"}}
```

A different change to each record:

```json
{
  "doctype": "ToDo",
  "records": [
    {"name": "abc123", "data": {"status": "Closed"}},
    {"name": "def456", "data": {"priority": "High"}}
  ]
}
```

Each record goes through the single-update path, with the same checks.
- At most 100 records per call; split a larger job into several calls.
- `mode: "all_or_nothing"` (the default) saves nothing if any record fails, and `failed_record` names the record and its error. `mode: "continue"` saves the records that pass and lists each record's outcome in `results`.
- Customisation DocTypes (Custom Field, Property Setter, Server Script, Client Script, DocType, Workflow, Report, Print Format, Notification and similar) are refused in a batch: write them one at a time so each one is previewed.

## Small edits to long text and code

To change part of a long field, such as a FAC Page's `html`, `script` or `style`, or a Server Script's `script`, pass `edits` with `name` instead of sending the whole field again. Each edit is `{"field", "find", "replace"}`:

```json
{
  "doctype": "FAC Page",
  "name": "overdue-invoices-a1b2",
  "edits": [
    {"field": "script", "find": "limit: 20", "replace": "limit: 50"},
    {"field": "style", "find": "#tasks td { padding: 4px 8px; }", "replace": "#tasks td { padding: 8px 12px; }"}
  ]
}
```

- `find` is literal text, not a pattern. Copy it from the current code (fetch it with `get_document` first) and keep it short but unique.
- `find` must match its field **exactly once**. Zero matches or several both fail, so add surrounding text until it is unique.
- Edits apply in order, and a later edit sees the result of the earlier ones.
- A field stored with Windows line endings (`\r\n`) keeps them: a plain newline in `find` and `replace` is read as `\r\n`.
- Only text and code fields take edits: Small Text, Text, Long Text, Text Editor, Markdown Editor, HTML Editor, Code and JSON. Any other field is refused.
- `edits` needs `name`. It is refused with `names` or `records`.
- You can send `data` as well, but a field may not appear in both `edits` and `data`.
- Send the whole field in `data` only for a rewrite.

If an edit cannot be applied, nothing is saved and the result carries `error_type: "edit_not_applied"`, the `field` and `match_count` (how often `find` matched). Fetch the field again, then retry with a `find` that matches once.

The saved record goes through the same checks as any update, so permissions, restricted fields and the Server Script rules apply to the edited result.

## Fields the user may not change

A field above the user's write permission level has no editor in Desk, and on save Frappe keeps its stored value.

- An `edits` entry on such a field is refused before anything is matched, with `error_type: "field_not_writable"`. Don't retry it with another `find`; tell the user they can't change that field.
- A value for such a field in `data`, including a field of a child row (`items.discount_percentage`), is not saved. The rest of the update is. The reply lists those fields in `not_applied_fields`, not in `updated_fields` (or `fields_validated` for `validate_only`), and the `message` says the stored values were kept. Tell the user which fields did not change; never say they were updated.

## Checking a change without saving

Pass `validate_only: true` to test a change, typically a rule that runs when a record is edited (a Before Save server script, a validate hook that compares old and new values):

```json
{"doctype": "ToDo", "name": "abc123", "data": {"priority": "High"}, "validate_only": true}
```

The change goes through the same checks as a real update: write permission on the record, restricted and higher-permlevel fields, the submitted-record rules, link checks. Then the record's Before Validate and Before Save rules (Before Save (Submitted Document) on a submitted record) run, with the stored values still readable, so a rule can compare old and new. Then everything is undone. Nothing is saved, including anything those rules wrote.

- A pass returns `validation_passed: true`. A refusal returns `success: false` and the rule's own message in `error`.
- It does not check mandatory fields or Select values, and it does not run After Save rules or `before_save`, so the real update can still fail. A pass is not proof the save will succeed.
- With `names` or `records`, every record is checked, nothing is saved, and `results` lists each record's outcome.
- Outside effects a rule causes (an email sent directly, a call to another system) are not undone. On a business DocType the dry run still asks for approval.

## Best Practices

1. **Fetch first with `get_document`** — understand current values (and child-row `name`s) before updating.
2. **Only include changed fields** — don't send the entire document. For a small change to a long text or code field, use `edits` rather than resending the field.
3. **Use the parent doctype for child-row edits** — never target a child-table doctype directly.
4. **Prefer patch mode for child tables** — it's surgical and won't drop rows you didn't mean to.
5. **Use replace mode only when you intend a wipe-and-refill** — it discards any row you omit.
6. **Link fields use the `name`** — not the display title. Use `search_documents` with `purpose: "link_value"` to find valid values.
7. **Cannot update submitted documents** — `docstatus=1` documents must be amended or cancelled first.

## Several records at once

Pass `documents` instead of `doctype`, `name` and `data`: one call, so the user approves **once** for all of them.

```json
{
  "documents": [
    {"doctype": "Customer", "name": "CUST-0001", "data": {"territory": "Karnataka"}},
    {"doctype": "Customer", "name": "CUST-0002", "data": {"territory": "Karnataka"}}
  ]
}
```

- **Up to 100 records**; each `data` works as for one record (child tables included).
- **Customisations and schema changes one at a time.** A customisation (Custom Field, Property Setter, Client or Server Script, Custom DocPerm, DocType, Role, Report, Print Format, Notification, Workflow, Workflow State, Workflow Action Master) or a record whose save changes the database schema (Inventory Dimension, Accounting Dimension, Service Level Agreement) is refused in `documents`, before anything is changed: `error_type: "one_at_a_time"`, with every such record in `problems`. Update each of them on its own, with `doctype`, `name` and `data`, one call each (the user approves each customisation); the other records may still go as a list. Any other record whose save would change the schema fails the list the same way (`error_type: "schema_change_in_list"`), and nothing is changed.
- **All or nothing.** Every record is checked first (permission, restricted fields); then they are updated one by one with the same checks as a single record. If one fails, none is changed, and the error names it: "Document 2 (Customer 'CUST-0002') couldn't be updated: … Nothing was updated." What a save sends out at once can't be taken back, as with one record: a Notification's Slack or SMS message, say.
- **No keys that start with an underscore**, except a child row's `_delete`. `_assign`, `_comments`, `_liked_by`, `_user_tags` and the like are Frappe's own: a record (or a child row) with one is refused before anything is changed, `error_type: "internal_key"`, with each record and key in `problems`.
- **Show the user the changes as a table before calling.** The approval card then shows one table per DocType: each record's name, then every field it changes.

Reply: `{"success": true, "updated": [{"doctype": "Customer", "name": "CUST-0001"}, …], "message": "Updated 2 records."}`. When nothing was changed: `success: false`, the `error`, and `problems` (each with the record's number `document` and why).

## Edge Cases

- **Direct child-doctype updates are rejected.** Calling `update_document` with `doctype: "Sales Order Item"` (or any other child-table doctype) returns `error_type: "child_doctype_direct_update"`. If you can read the parent document, the response also names the parent doctype, parent name, and parent table fieldname so you can retry on the parent.

  ```json
  {
    "success": false,
    "error_type": "child_doctype_direct_update",
    "child_doctype": "Sales Order Item",
    "parent_doctype": "Sales Order",
    "parent_name": "SO-0001",
    "parent_table_fieldname": "items",
    "suggestion": "Call update_document with doctype='Sales Order', name='SO-0001', and data={'items': [{'name': '...', ...fields to change...}]}. Patch mode will update only the named row; other rows are untouched."
  }
  ```

- **Patch references a row `name` that doesn't exist** → `error_type: "child_row_not_found"`. No silent skipping.
- **`_delete: true` without a `name`** → rejected. Deletion is only meaningful for rows already on the doc.
- **Restricted fields in a child row** — sensitive fields registered for the *child* doctype (e.g., `secret_key`) are blocked the same way as on the parent. Error names the offending field and child doctype.
- **Submitted documents** (`docstatus=1`) — cannot update. Cancel with `document_action` action `"cancel"` (it needs the user's reason), then `document_action` action `"amend"` creates a new draft you can update. If the DocType has an active Workflow, cancel through `run_workflow` instead.
- **Cancelled documents** (`docstatus=2`) — read-only. Use `document_action` action `"amend"` to create a new draft, then update that draft.
- **Read-only fields** — computed fields (e.g., `grand_total`) cannot be set; they recompute on save.
- **Validation runs on save** — invalid field combinations will fail.
- **`workflow_state`** — don't update directly, use `run_workflow` instead.
