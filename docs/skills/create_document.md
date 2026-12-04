# How to Use create_document

## Overview

The `create_document` tool creates new Frappe documents (records). It handles field validation, mandatory field checks, and permission verification automatically.

## Parameters

| Parameter | Type | Required | Default | Description |
|-----------|------|----------|---------|-------------|
| `doctype` | string | **Yes**, except with `documents` | — | Exact DocType name |
| `data` | object | One of `data`/`records` | — | Field values as key-value pairs |
| `records` | array | One of `data`/`records` | — | Several records of this DocType, each a field dict like `data`. See **Creating many records** |
| `mode` | string | No | `all_or_nothing` | For `records`: `all_or_nothing` or `continue` |
| `submit` | boolean | No | `false` | Submit after creation (for submittable DocTypes). Not with `documents`. Under an active Workflow the document is created as a draft instead |
| `validate_only` | boolean | No | `false` | Validate without saving — use to test data format |
| `documents` | array | Instead of `doctype` and `data` | — | Records of several DocTypes: a list of `{doctype, data}`, up to 100, all created or none. See **Several records at once** |
| `import_session` | string | No | — | With `documents`: the import session whose missing masters these are. See **Missing masters of an import** |

## Response Format

```json
{
  "success": true,
  "result": {
    "success": true,
    "doctype": "ToDo",
    "name": "TODO-00001",
    "data": { ... full document ... },
    "message": "ToDo 'TODO-00001' created successfully"
  }
}
```

`url` links to the record's form. For a `FAC Page`, `page_url` is also returned: the `/app/fac-pages/<name>` link (a personal page's name is its slug plus an owner tag) where the page itself opens.

## Best Practices

1. **Check required fields first** — use `get_doctype_info` to see mandatory fields before creating.
2. **Use `validate_only: true` first** — test your data structure without actually creating the document.
3. **Link fields expect the `name` (ID)** — not the display title. Use `search_documents` with `purpose: "link_value"` to find valid values.
4. **Don't set auto-generated fields** — `name`, `creation`, `modified`, `owner` are set automatically.
5. **Handle naming series** — DocTypes with naming series auto-generate names; don't pass `name` unless it uses manual naming.
6. **Use `submit: true` carefully** — only when explicitly requested. Creates and submits in one step. If the submit is refused (a validation, a closed period), the document is kept as a clean draft and `submit_error` says why. If the DocType has an active Workflow, it is created as a draft and not submitted: continue with `run_workflow`, which applies the workflow's approval rules.

## Common Patterns

### Simple document
```json
{
  "doctype": "ToDo",
  "data": {
    "description": "Follow up with client",
    "priority": "Medium",
    "date": "2024-06-15"
  }
}
```

### Document with child table
```json
{
  "doctype": "Sales Invoice",
  "data": {
    "customer": "Grant Plastics Ltd.",
    "items": [
      {
        "item_code": "ITEM-001",
        "qty": 5,
        "rate": 100
      }
    ]
  }
}
```

### Document with a Table MultiSelect field
A Table MultiSelect takes an array of its link values, as Desk sends it. Each value fills the field `get_doctype_info` reports as that table's `link_field`. Objects work too: `[{"user": "jane@example.com"}]`.
```json
{
  "doctype": "User Group",
  "data": {
    "name": "Reviewers",
    "user_group_members": ["jane@example.com", "raj@example.com"]
  }
}
```

### Validate before creating
```json
{
  "doctype": "Customer",
  "data": {
    "customer_name": "New Corp",
    "customer_type": "Company"
  },
  "validate_only": true
}
```

### Create and submit in one step
```json
{
  "doctype": "Journal Entry",
  "data": { ... },
  "submit": true
}
```

## Creating many records

For one record send only `data`; an empty `records` (`[]`) counts as not sent. `data` and a filled `records` together are refused.

For many records of **one DocType**, pass `records` instead of `data`. Each record is checked exactly as a single create would be, including child tables, restricted fields and `submit`.

```json
{
  "doctype": "ToDo",
  "records": [
    {"description": "Call supplier A"},
    {"description": "Call supplier B"}
  ]
}
```

- With `validate_only: true`, every record is checked, nothing is saved, and every failing record is reported, not just the first.
- At most 100 records per call; split a larger job into several calls.
- `mode: "all_or_nothing"` (the default) saves nothing if any record fails, and `failed_record` names the record and its error. `mode: "continue"` saves the records that pass and lists each record's outcome in `results`.
- Customisation DocTypes (Custom Field, Property Setter, Server Script, Client Script, DocType, Workflow, Report, Print Format, Notification and similar) are refused in a batch: write them one at a time so each one is previewed.
- **Several of them at once, one approval:** one at a time means one `create_document` call per record, but
  send **all those calls in ONE response, as parallel tool calls**: never wait for one's approval before
  sending the next. The chat then shows them on **one card** ("13 changes go live") with every record
  listed, each still reviewable, approved once. Sent one after another, the user gets an approval per record
  (live, 2026-11-19 and 2026-11-20: 13 Custom Fields, 13 approvals). Before the calls, show the user a table
  of what is added (field, type, form, where it goes).
- **`records` is not a way to import a user's file** either: a file goes through the import tools (see below).

## Several records at once

For records of **several DocTypes** (or an import's missing masters), pass `documents` instead of `doctype` and `data`: one call, so the user approves **once** for all of them.

**`documents` is not a way to import a user's file.** A file goes through the import tools: `start_import_session`, `dry_run_import`, then `start_import`; if they fail, stop and tell the user what failed and the error. Never create the file's records here instead, one by one or as a list. The one exception is a session's missing masters, with `import_session` (see **Missing masters of an import**).

```json
{
  "documents": [
    {"doctype": "Customer Group", "data": {"customer_group_name": "Hospitals", "parent_customer_group": "All Customer Groups"}},
    {"doctype": "Territory", "data": {"territory_name": "Karnataka", "parent_territory": "All Territories"}},
    {"doctype": "UOM", "data": {"uom_name": "Dozen"}}
  ]
}
```

- **Up to 100 records.** More than that: split them into several calls.
- **Customisations and schema changes one at a time.** A customisation (Custom Field, Property Setter, Client or Server Script, Custom DocPerm, DocType, Role, Report, Print Format, Notification, Workflow, Workflow State, Workflow Action Master) or a record whose save changes the database schema (Inventory Dimension, Accounting Dimension, Service Level Agreement) is refused in `documents`, before anything is created: `error_type: "one_at_a_time"`, with every such record in `problems`. Create each of them on its own, with `doctype` and `data`, one call each (the user approves each customisation); the other records may still go as a list. Any other record whose save would change the schema fails the list the same way (`error_type: "schema_change_in_list"`), and nothing is created.
- **In order:** put a parent before the records under it.
- **All or nothing.** Every record is checked first (permission, restricted fields); then they are created one by one with the same checks as a single record. If one fails, none is kept, and the error names it: "Document 2 (Territory) couldn't be created: … Nothing was created." Fix it, or take it out, and call again. What a save sends out at once can't be taken back, as with one record: a Notification's Slack or SMS message, say.
- **No keys that start with an underscore.** `_assign`, `_comments`, `_liked_by`, `_user_tags` and the like are Frappe's own: a record (or a child row) with one is refused before anything is created, `error_type: "internal_key"`, with each record and key in `problems`. Only `__newname`, the name of a record named by prompt, may be sent.
- **Show the user the list as a table before calling.** The approval card then shows one table per DocType with every record and every field it sets.
- `validate_only` validates each record on its own and creates none. `submit` is for one record at a time: create a list as drafts, then submit each.

Reply: `{"success": true, "created": [{"doctype": "Customer Group", "name": "Hospitals"}, …], "message": "Created 3 records."}`. When nothing was created: `success: false`, the `error`, and `problems` (each with the record's number `document` and why).

## Missing masters of an import

`dry_run_import` lists the masters a migration file needs that don't exist yet and can be created from their name (`masters_plan`): Customer Groups, Territories, UOMs, Brands and the like. Create them with this tool, `documents` and **`import_session`**:

1. **Show the plan as one table**, with every record: DocType, name, parent, rows it fixes. Let the user change a parent; it must be an existing group of the same tree (e.g. a Customer Group with "Is Group" ticked), or a missing one added to the list (below). Show a tree record's full path, e.g. "All Customer Groups > Retail > Online". Ask once: "Create these 4 records?"
2. **Call once** with each plan entry's `doctype` and `data`, and the session:

   ```json
   {
     "import_session": "IMP-2026-00012",
     "documents": [
       {"doctype": "Customer Group", "data": {"customer_group_name": "Hospitals", "parent_customer_group": "All Customer Groups"}},
       {"doctype": "Market Segment", "data": {"market_segment": "Healthcare"}}
     ]
   }
   ```

3. **Show the change log**: the same table with a Result column. Then call `dry_run_import` again without fixes: the rows that needed them now pass.

With `import_session` and many missing masters (more than a few, or more than 100), pass `planned_masters` instead of `documents`: `{"count": <how many masters_plan has>, "shared": {"Customer": {"customer_group": "Commercial", "territory": "India"}}}`. Every master the latest check planned is created as planned, with the shared values (only a party's group or territory), in one approval; a wrong count is refused with the right one. With `import_session` and `documents`, each record must be one of that session's missing masters as its **latest** check planned it: the same DocType and name, only the name and the parent. The one addition: a **missing parent** the user wants a record under, with its own parent (an existing group, or another missing one), e.g. `{"customer_group_name": "Retail", "parent_customer_group": "All Customer Groups"}` before Online goes under Retail. It is created first, as a group, whatever order the list has; records under each other are refused. Send every record **as it is created**, since the approval card shows what you send: its parent (the tree's root when the user chose none, as masters_plan gives it), and `"is_group": 1` on a missing parent another record goes under (on any other record it is refused). A record sent otherwise is refused, and the refusal gives the data to send. **Never invent one**; to use another name, map the rows instead. Each record created is listed on the session (**Created Records**). Refused, with nothing created, when the file or its mapping changed since the check (check again first), or a record already exists or can't be created here.

A missing record that can't be created has no `create` fix in the check; its group has `cannot_create` saying why. For example: ERPNext names it itself (Customer, Supplier, Warehouse, Account), it needs more than a name (Item, Price List), it is a system record (Currency, User), it is a Company, or the file imports that DocType itself. Offer **map** to an existing record, or **leave out** the rows.

## Edge Cases

- **Submittable DocTypes** are created in Draft state (`docstatus=0`) by default — use `submit: true` or `document_action` tool separately.
- **Mandatory fields** that are missing cause a validation error — check with `get_doctype_info` first.
- **Unique constraints** — if a field has `unique=1`, duplicate values will fail.
- **Permission errors** — the current user must have "create" permission on the DocType. A refusal returns `error_type: "permission_error"` with Frappe's own reason in `error`; it is not a field problem, so do not retry with different values.
- **ToDo** — Frappe decides who may create a ToDo. Before Frappe v16.32.0 / v15.119.0, a user without a role that grants ToDo create (such as System Manager) may create only a ToDo that names them (`allocated_to` or `assigned_by`), so one that names nobody is allocated to them, and one naming someone else is refused; from those releases a user may create any ToDo. Omitting `allocated_to`, as the example above does, therefore works on every release. If Frappe refuses, `error` gives its reason.
- **Default values** — fields with defaults are auto-populated if not specified.
- **Fields the user may not set** — a field above the user's write permission level keeps its default: Frappe drops the value given. The record is still created; the reply lists those fields in `not_applied_fields` (and leaves them out of `fields_validated` for `validate_only`). Tell the user those values were not set.
- **`warnings`** — a child-row value the record's rules changed on save is reported with what was asked and what was saved, except for a field the user may not read: that one is not reported at all.
- **Child table rows** — pass as arrays of objects under the child table fieldname. A Table MultiSelect also accepts an array of its link values (see the example above). A plain Table does not, because no single field says what a bare value means; that returns `error_type: "child_table_handling_error"` with the `field`.
- **Restricted fields in a child row** — each row is checked against its child doctype's restricted fields, as on the parent. When you copy rows from another document, leave out system fields such as `owner`, `creation`, `docstatus` and `idx`.
- **Child-table doctypes** — `create_document` with a child doctype such as `Sales Invoice Item` is refused with `error_type: "child_table_doctype"` and the `parent_doctypes` it belongs to. A row exists only inside its parent, so add it with `update_document` on the parent document.

## In a migration plan

When the session is in a migration plan (its `migration_plan` is set), don't ask the user here:
`dry_run_import` with `plan` gathers every question of the plan into one list. Missing masters of a planned session aren't created with `create_document`: answer their question with the `create` fix, and the plan creates them when it runs.
