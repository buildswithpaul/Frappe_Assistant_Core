# How to Use list_documents

## Overview

The `list_documents` tool searches and lists Frappe documents with filtering, field selection, and ordering. For business totals try `report_list(query=...)` first and use grouped totals here only when no report fits; cite the DocType and filters you used in the answer.

## Parameters

| Parameter | Type | Required | Default | Description |
|-----------|------|----------|---------|-------------|
| `doctype` | string | **Yes** | — | Exact DocType name (e.g., `"Sales Invoice"`, `"Customer"`) |
| `filters` | object | No | `{}` | Key-value filter pairs |
| `fields` | array | No | standard fields | Specific field names to return |
| `limit` | integer | No | 20 | Max results (max: 1000) |
| `offset` | integer | No | 0 | Records to skip; pass the previous response's `next_offset` |
| `order_by` | string | No | `"creation desc"` | Sort expression |

**Paging:** when `has_more` is true the response carries `next_offset`; pass it as `offset` for the next page. Use `limit` to control page size.

## Submitted-Only Default

For **submittable** DocTypes (Sales Invoice, Purchase Invoice, Sales Order, Payment Entry, Stock Entry, and so on) the tool applies `docstatus: 1` automatically when you do not set `docstatus` yourself. Cancelled and draft documents keep their monetary field values, so including them silently inflates any total you compute from the result set.

The applied default is echoed in `filters_applied` and called out in `message`.

To opt out, pass `docstatus` explicitly:

| Goal | Filter |
|------|--------|
| Submitted only (default) | — |
| Cancelled only | `{"docstatus": 2}` |
| Drafts and submitted | `{"docstatus": [0, 1]}` |
| Everything | `{"docstatus": [0, 1, 2]}` |

Non-submittable DocTypes (Customer, Item, Supplier, User, ToDo, …) have no `docstatus` semantics and are unaffected.

## Fields You Cannot Read

A field you are not allowed to read cannot be used to narrow or sort a query either. The tool
refuses a request that names one in `filters`, in `order_by`, or inside an expression or alias in
`fields` (such as `max(field)` or `field as x`), and says which field. That covers fields above
your permission level and fields FAC withholds for your role, such as passwords and API keys.

Retry without that field. Do not look for another way to reach its value.

## Listing Users

A user with the Assistant User role, or no assistant role, sees only their own User record, even
where the site lets them read User. A colleague missing from the list is not proof that the user
doesn't exist. `search_documents` applies the same rule.

## Response Format

```json
{
  "success": true,
  "result": {
    "success": true,
    "doctype": "Customer",
    "data": [ { "name": "CUST-00001", "customer_name": "Acme Corp" } ],
    "count": 5,
    "total_count": 42,
    "has_more": true,
    "next_offset": 5,
    "filters_applied": { "status": "Active" },
    "message": "Found 5 Customer records"
  }
}
```

Key response fields:
- `data` — array of document records
- `count` — number of records returned in this response
- `total_count` — how many matching records you may read, each counted once even when a filter names a child-table field
- `has_more` — boolean indicating more records (or, with child-table fields, more rows) exist beyond this page
- `next_offset` — present only when `has_more` is true: the `offset` of the next page
- `unresolved_filters` — **present only on zero-row results** when a Link filter value matched no record (see below)

## Zero Results: Check `unresolved_filters` First

`count: 0` has two very different causes, and reporting the wrong one to the user is a factual error:

1. **The filter value is valid, there are genuinely no matching records.** "This customer has no open orders."
2. **The filter value matched no record at all.** The correct answer is "no customer by that name exists" — *not* "this customer has no orders."

When a query returns zero rows and a Link filter value resolves to nothing, the response adds `unresolved_filters`:

```json
{
  "success": true,
  "count": 0,
  "unresolved_filters": {
    "customer": {
      "value": "Grant Plastic",
      "matched": false,
      "target_doctype": "Customer",
      "suggestions": ["Grant Plastics Ltd."]
    }
  }
}
```

`suggestions` are ranked record names, ready to use directly in a retry. **Never report "no records found" when `unresolved_filters` is present** — either retry with a suggestion or ask the user which they meant.

The key is absent when every filter value resolves, so its absence confirms cause 1. It is only computed for zero-row results, and only for Link fields compared by equality — `like`, `in` and `!=` already say you don't know the exact value.

`success` stays `true` and `count` stays `0`: an unresolved filter is metadata, not an error.

## Filter Syntax

### Simple equality
```json
{"status": "Active", "customer_type": "Company"}
```

### Comparison operators
```json
{"creation": [">", "2024-01-01"], "grand_total": [">=", 1000]}
```

### IN operator
```json
{"status": ["in", ["Draft", "Submitted"]]}
```

### LIKE operator (text search)
```json
{"customer_name": ["like", "%tech%"]}
```

### NOT operator
```json
{"status": ["!=", "Cancelled"]}
```

### BETWEEN operator
```json
{"creation": ["between", ["2024-01-01", "2024-12-31"]]}
```

### IS SET / IS NOT SET
```json
{"phone": ["is", "set"]}
{"phone": ["is", "not set"]}
```

### By a value in a child table
A child table (such as `Has Role`) cannot be listed on its own. List the parent and name the
child field as `"<child doctype>.<field>"` (the table's fieldname works too, e.g. `"roles.role"`).
To see who holds a role:
```json
{"doctype": "User", "filters": {"Has Role.role": "Sales User"}, "fields": ["name", "full_name"]}
```
Operators work as usual: `{"Has Role.role": ["in", ["Sales User", "Sales Manager"]]}`. Use this
instead of `run_database_query`, which asks for approval on every call.

Each matching record comes back once, even when several of its child rows match. Add a child
field to `fields` (e.g. `"roles.role"`) to get one row per matching child row instead. Then
`count`, `limit`, `offset` and `has_more` all count rows, while `total_count` still counts records.

## Best Practices

1. **Always specify fields** — requesting only needed fields is faster and returns cleaner results. Leave empty to get standard fields (name + title field).
2. **Start with small limits** — use `limit: 5` for exploration, increase when you know what you need.
3. **Use filters liberally** — filtered queries are much faster than fetching all records.
4. **Check DocType name first** — if unsure of the exact name, use `search_documents` with `doctype: "DocType"` or `get_doctype_info` first.
5. **Check `has_more`** — if true, there are more records matching your filters beyond the current limit.
6. **Use `order_by`** — common patterns: `"creation desc"` (newest first), `"modified desc"`, `"name asc"`, `"grand_total desc"`.

## Common Patterns

### Find recent submitted invoices
```json
{
  "doctype": "Sales Invoice",
  "fields": ["name", "customer", "grand_total", "posting_date"],
  "order_by": "posting_date desc",
  "limit": 10
}
```
`docstatus: 1` is the default here — no need to pass it.

### Include cancelled documents (audit / reconciliation)
```json
{
  "doctype": "Sales Invoice",
  "filters": {"docstatus": [0, 1, 2]},
  "fields": ["name", "customer", "grand_total", "docstatus", "status"]
}
```

### Search by text pattern
```json
{
  "doctype": "Customer",
  "filters": {"customer_name": ["like", "%acme%"]},
  "fields": ["name", "customer_name", "customer_group", "territory"]
}
```

### Count pattern (get total without heavy data)
```json
{
  "doctype": "ToDo",
  "filters": {"status": "Open", "allocated_to": "user@example.com"},
  "fields": ["name"],
  "limit": 1
}
```
Then check `total_count` in the response for the full count.

### Totals by group (exact, permission-safe)
```json
{
  "doctype": "Sales Invoice",
  "filters": {"posting_date": [">=", "2026-01-01"]},
  "group_by": "territory",
  "aggregate": [
    {"function": "sum", "field": "base_grand_total"},
    {"function": "count", "field": "name"}
  ]
}
```
Returns `rows: [{"group_value": "North", "sum_base_grand_total": 125000.0, "count_name": 42}, ...]`, `row_count`, `has_more`, `filters_applied` and `docstatus_defaulted`. The database computes every figure over only the records the user may read (User Permissions included), so report these numbers as-is — never add up listed rows yourself.

- `function` is one of `sum`, `count`, `avg`, `min`, `max`; at most 5 aggregates. `sum` and `avg` need a Currency, Float, Int or Percent field; `min` and `max` also take a date or text field and return its earliest or latest value (the latest `posting_date` per customer, for example).
- `group_by` and every `field` must be a real field the user may read. Restricted and higher-permlevel fields are refused with an explanation.
- `group_by` alone returns the record count per group (`count_name`); `aggregate` alone returns a single total row without `group_value`.
- `order_by` ranks the groups by a total: pass one aggregate alias (`function_field`) plus `asc` or `desc`, for example `"sum_base_grand_total desc"` with `limit: 10` for the top 10 territories. Without it groups sort by the group value, so `limit` alone returns the first groups alphabetically, not the biggest. Anything other than a requested aggregate alias is refused, and `order_by` needs `group_by`.
- Grouping by a Date or Datetime field groups by exact day (each distinct value is its own group), not by month or year; to total per month, filter one month at a time or use a report.
- `fields` and `offset` are ignored. `limit` caps the number of groups (default 100); `has_more: true` means groups were cut off.
- Submittable DocTypes still default to submitted documents only (`docstatus_defaulted: true`).
- Prefer a report (`report_list` / `generate_report`) when one fits; use grouped totals for custom DocTypes or grouping by a custom field.

### Recover from an unresolved entity name
```json
{
  "doctype": "Sales Order",
  "filters": {"customer": "Grant Plastic"},
  "fields": ["name", "customer", "grand_total"]
}
```
Returns `count: 0` with `unresolved_filters.customer.suggestions: ["Grant Plastics Ltd."]`. Retry with the suggested name — do not report that the customer has no orders.

## Edge Cases

- **Virtual DocTypes** may not support all filter operators
- **Child tables** cannot be queried directly — query the parent DocType instead
- **Permission filters** are applied automatically — results only include documents the user can read
- **Link fields** store the `name` (ID), not the display value — use the ID in filters
- **Maximum limit is 1000** — for totals over larger datasets, pass `group_by` and `aggregate` (above) instead of listing rows
