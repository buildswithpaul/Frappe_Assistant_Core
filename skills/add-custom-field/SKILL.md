---
name: add-custom-field
description: "Use when asked to add a field to a form, capture extra information on a document, or put a new field on a DocType such as Delivery Note or Sales Invoice."
---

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

# Add a Custom Field

## Overview

Adds a field to an existing form, such as "add a vehicle number to Delivery Note" or "we need a PO reference on every invoice". This creates a `Custom Field` document, and Frappe adds the database column when it's saved. Follow `get_skill("setup-change-protocol")` for the plan, the confirmation and the change log. This skill covers what goes into the record.

**Only a System Manager can do this.** `Custom Field` is write-protected for every other role.

**Talk to the user in business words.** Never show field names, flags or option keys in what you tell the user unless they ask (for example a server-scripts flag, `custom_` names or "Insert after"). Say "server scripts are switched off", "after the Customer field", "the Required By date". See `setup-change-protocol`.

**Several fields at once** (e.g. a file's columns that fit no field): one `create_document` call per field,
all sent **in ONE response as parallel tool calls** (never one after another's approval), so the user
approves them on one card ("N changes go live"). Show the table of fields first (label, type, form, placed
after). Never in `records` or `documents`: they refuse a customisation.

## When to use

- "Add a field for X on Y", "we need to capture X on every Y", "can Y have a place to enter X?"

**Not for** changing a standard field's label, default, mandatory flag or visibility. That's a `Property Setter`, which the user can set in **Customize Form**. Not for a whole new document type.

## Workflow

1. **Check the field doesn't already exist, by searching rather than reading the whole form.** `get_doctype_info` on a large doctype is cut off before you see most of it. Delivery Note alone has 184 fields, about 150,000 characters. Search instead with `run_database_query`, using two or three words for the *meaning*, not just the user's wording:

   ```sql
   SELECT fieldname, label, fieldtype, 'standard' AS source FROM `tabDocField`
   WHERE parent = '<DocType>' AND (LOWER(label) LIKE '%<word>%' OR fieldname LIKE '%<word>%')
   UNION ALL
   SELECT fieldname, label, fieldtype, 'custom' FROM `tabCustom Field`
   WHERE dt = '<DocType>' AND (LOWER(label) LIKE '%<word>%' OR fieldname LIKE '%<word>%')
   ```

   ERPNext's labels are often longer than what users say, so search every form of the word. For example, "PO" also appears as "purchase order", and "GST" as "tax". If a match exists, show the user where it is instead of adding a second one. It may be hidden in a collapsed section.
2. **Pick the right doctype.** A value for the whole document goes on the parent (`Delivery Note`). A value per line goes on the item table (`Delivery Note Item`). Ask if it's ambiguous.
3. **Pick the fieldtype** from what the user will type:

   | They'll enter | `fieldtype` | `options` |
   |---|---|---|
   | Short text, a code, a number plate | `Data` | — |
   | A paragraph | `Small Text` | — |
   | A whole number / a decimal | `Int` / `Float` | — |
   | Money | `Currency` | — |
   | A date | `Date` | — |
   | Yes / no | `Check` | — |
   | One of a fixed list | `Select` | Values separated by `\n` |
   | Another record (a Customer, an Employee) | `Link` | The DocType name |
   | A file | `Attach` | — |

4. **Place it where people will see it.** Unless the user says otherwise, put the new field on the **first tab**, in an **expanded** section (not a collapsed one), so it is visible without clicking. Set `insert_after` to the `fieldname` of an existing field in that section, taken from your search results. Search for a neighbouring field the same way if you need one. It must exist, or the save fails.
5. **Plan, confirm and create** through the protocol.
6. **Read where it landed and say so.** The `create_document` and `update_document` result carries `location`: the tab, the section, whether that section starts collapsed, and whether the tab is the first one. Tell the user in business words ("on the Details tab, in the Customer section"). If it is collapsed, or on a tab other than the first, and the user did not choose that place, move it before you report: `update_document` the same Custom Field with a new `insert_after` pointing at a field in an expanded section on the first tab, then read the new `location`. If the user did pick the place, report it as it is and mention that the section starts closed.
7. **Link the form, not the setup record.** Give the user the `applies_to.url` link, which opens the form that now has the field. Never offer the link to the Custom Field record as the place the field shows: it opens the setup record, not the form.

## Reference

```json
{
  "doctype": "Custom Field",
  "data": {
    "dt": "Sales Invoice",
    "label": "Sales Channel",
    "fieldtype": "Select",
    "options": "Online\nRetail\nDistributor",
    "insert_after": "customer_group",
    "allow_on_submit": 0,
    "in_list_view": 0,
    "in_standard_filter": 1
  }
}
```

- **Leave `fieldname` out.** Frappe derives it from the label as `custom_<label>` (here, `custom_sales_channel`). The prefix keeps it from clashing with a field a future ERPNext release adds.
- `reqd: 1` makes it mandatory. `allow_on_submit: 1` lets users fill it in after the document is submitted. `in_standard_filter: 1` puts it in the list-view filter bar, and `in_list_view: 1` adds it as a list column.
- `depends_on: "eval:doc.customer_group == 'Export'"` shows the field only when that condition holds.

## Gotchas

- **Carrying the value forward.** When a Delivery Note is turned into a Sales Invoice, Frappe copies fields that have the **same fieldname** on both. To carry the value along, create the same label on the next doctype too. Same label, same `custom_` fieldname.
- **Mandatory on an existing form.** Existing drafts can't be saved until someone fills the new field. Submitted documents aren't affected. Warn the user before setting `reqd: 1`.
- **The fieldtype is mostly permanent.** Frappe only allows changes between compatible types, so `Data` → `Link` later is refused. Choose carefully now.
- **Submitted documents won't show a value.** The field is empty on everything created before it existed.
- **Undoing it keeps the data.** Deleting a Custom Field removes it from the form, but Frappe keeps its database column and the values already saved. Nothing is lost, and nothing is shown. Say so, so the user does not expect deletion to clear old values.
- The user may need to reload the form to see the new field.

## Anti-patterns

- Adding a duplicate of a standard field because you searched only the user's exact words, or read a truncated `get_doctype_info` result.
- Setting `fieldname` by hand without the `custom_` prefix.
- Using `Data` for something that should link to an existing record, like a customer or an employee.
