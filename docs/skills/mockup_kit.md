# Mockup Kit

## Overview

Use this kit to write the `mockup_html` shown with a build plan. The mockup is plain HTML in a sandboxed preview that already carries the kit's styles. It cannot load anything from the network and cannot reach the page around it, so write static markup only.

The same classes work in a FAC Page's `html` (see the `fac-page` skill), so a mockup can become the page itself.

## Rules

- Write the inside of a page: no `<html>`, `<head>` or `<body>` tags.
- Use inline `<svg>` or `data:` URIs for images. Nothing external loads (no fonts, scripts, stylesheets or image URLs).
- Keep it under 200 KB, and show the screen as the user will see it, with sample data.
- Colour only with the kit's tokens: `var(--mk-bg)` (page), `var(--mk-surface)` (inputs, quiet panels), `var(--mk-border)`, `var(--mk-text)`, `var(--mk-text-muted)`, `var(--mk-primary)` with `var(--mk-primary-text)`, and `var(--mk-danger)`, `var(--mk-ok)`, `var(--mk-warn)`. The kit switches them to Desk's light or dark theme, in the mockup, the page panel and Desk alike. A page or mockup that names any colour of its own (`#fff`, `white`, `rgb(…)`, in its style or an inline `style`) is always shown light, even in a dark Desk. For a severity, use the `mk-sev-*` badge classes.

## Classes

| Class | Use |
|---|---|
| `mk-page` | outer wrapper, adds padding and spacing |
| `mk-card` | bordered panel |
| `mk-btn`, `mk-btn-primary` | buttons (primary is the filled one) |
| `mk-badge` | small status pill |
| `mk-table` | table with a muted header row |
| `mk-field` | a label above an input, select or textarea |
| `mk-tabs` | row of tabs; mark the current child with `active` |
| `mk-stat` | a small label over a large number |
| `mk-chart` | a chart container, full width and 320 px high; `fac.chart` adds it |

## Example

```html
<div class="mk-page">
  <div class="mk-tabs"><span class="active">Overview</span><span>Activity</span></div>
  <div class="mk-card">
    <div class="mk-stat"><span>Open orders</span><span>24</span></div>
  </div>
  <div class="mk-field"><label>Customer</label><input value="Acme Ltd"></div>
  <table class="mk-table">
    <tr><th>Order</th><th>Status</th></tr>
    <tr><td>SO-0001</td><td><span class="mk-badge">Draft</span></td></tr>
  </table>
  <button class="mk-btn mk-btn-primary">Save</button>
</div>
```

## Charts in a FAC Page

A mockup is static, so it cannot draw a chart; show a sample chart as an inline `<svg>` there. A FAC Page's `script` (personal, or shared and published) can call `fac.chart(el, option)`, which draws an [ECharts](https://echarts.apache.org/en/option.html) `option` into `el` as SVG. It works the same in the chat's page panel and in Desk.

- Bar, line and pie charts, with the grid, tooltip, legend and title components. No other ECharts chart type or component is loaded, and `fac.chart` throws for any other series type.
- Series take the FAC palette unless the option sets its own `color`.
- It returns `{update(option), dispose()}`. `update` merges a new option in, as ECharts' `setOption` does.
- The container gets `mk-chart`. Set a different height in the page's `style` if 320 px does not suit.

```html
<div class="mk-page">
  <div class="mk-card"><div class="sales-chart"></div></div>
</div>
```

```js
frappe.db.get_list("Sales Invoice", {
  fields: ["customer", "grand_total"],
  filters: { docstatus: 1 },
  limit: 10,
}).then((rows) => {
  fac.chart(root_element.querySelector(".sales-chart"), {
    tooltip: {},
    xAxis: { type: "category", data: rows.map((r) => r.customer) },
    yAxis: { type: "value" },
    series: [{ type: "bar", data: rows.map((r) => r.grand_total) }],
  });
});
```

For figures a report already computes, read the report with `fac.report(name, filters)` and chart its rows or period columns instead of recomputing them (`get_skill("page-reports")`).

## Pages people type into

A page can let people type into records with the page tools. They work in Desk, beside the chat and on a personal page, so use them for anything people edit on a page, never `frappe.ui` dialogs, `frappe.prompt` or a hand-built form. The records belong in a doctype (`get_skill("fac-page")`); the tools only show and save them.

**Pages for a meeting.** The user presents a published page with the **Present** button, in Desk or beside the chat: full screen, one `mk-section` at a time, moved with the arrow keys, Esc to leave. Build every page meant for a meeting from `mk-section` blocks, one per screen, each with a short `data-title` such as "Company", "Finance" or "Decathlon". A page without sections presents as one screen.

| Class | What |
|---|---|
| `mk-section` | one block of the page, such as one business unit, and one screen in Present mode; give it a `data-title`, which Present shows as the screen's title |
| `mk-section-head` | the section's title row: title on the left, meta and actions on the right |
| `mk-section-meta` | small muted text, such as `fac.updated(doc)` |
| `mk-list` | a plain list of rows (`fac.editList` uses it) |
| `mk-text` | text that keeps its line breaks (`fac.editText` uses it) |
| `mk-edit` | marks a control that changes data; Present mode hides it, and the page tools mark their own edit controls |
| `mk-sev-high`, `mk-sev-med`, `mk-sev-low` | add to `mk-badge` for a HIGH, MED or LOW severity |
| `mk-status-done`, `mk-status-pending` | an 8px dot for "filled in" or "still to do"; put a word or `aria-label` beside it |

- **`fac.canWrite(doctype, name)`** resolves `true` when the viewer may change the record. It only decides whether to show edit controls; the server checks every save.
- **`fac.hasRole(role)`** resolves `true` when the viewer holds `role`, asking once per page run. Use it for `canEdit` on a unit's record, from the unit's `editor_role` (`get_skill("fac-page")`); the record's Server Script still decides every save.
- **`fac.updated(doc)`** returns "Updated by … · date" from the record's `modified_by` and `modified`.
- **`fac.editList(el, { doctype, name, table, columns, canEdit, emptyText })`** shows the record's child table `table` as a list and, for someone who may change the record, an Edit button to edit, add and remove rows. Each column is `{ fieldname, label, fieldtype }` with `fieldtype` `"Data"`, `"Small Text"` or `"Select"` (give `options`), and `badge: true` to show the value as a severity badge. Save keeps every field the page does not show. If someone else changed the record since the page read it, Frappe refuses the save ("modified after you have opened it"): the rows stay as typed with that reason below them, so tell the user to reload the page. Any other refusal shows the same way. Leave `canEdit` out to ask `fac.canWrite`. Pass `onSaved(doc)` to hear about each save, with the saved record, for example to refresh a `fac.updated(doc)` line beside the list. Every list and text on a page shares the record's latest saved time, so two lists on one record both save; a change by someone else is still refused. It resolves `{ reload() }`.
- **`fac.editText(el, { doctype, name, fieldname, multiline, canEdit, emptyText })`** does the same for one text field.
- **`fac.periodPicker(el, { options, value, onChange, label })`** draws a period select. `options` are strings or `{ value, label }`. A change calls `onChange(value)`; the returned `set(value)` moves it without calling back, and `value()` reads it.

On a personal page each save asks the user first, listing the fields and rows it changes.

```html
<div class="mk-page">
  <div id="period"></div>
  <section class="mk-card mk-section" data-title="Decathlon">
    <div class="mk-section-head"><h3>Decathlon</h3><span class="mk-section-meta" id="updated"></span></div>
    <div id="risks"></div>
    <div id="notes"></div>
  </section>
</div>
```

```js
const show = async (period) => {
  const [row] = await frappe.db.get_list("BU Update", { filters: { period, business_unit: "Decathlon" }, fields: ["name"], limit: 1 });
  if (!row) {
    root_element.querySelector("#risks").textContent = __("Not filled in yet");
    root_element.querySelector("#notes").textContent = "";
    root_element.querySelector("#updated").textContent = "";
    return;
  }
  const doc = await frappe.db.get_doc("BU Update", row.name);
  const unit = await frappe.db.get_doc("Business Unit", "Decathlon");
  const canEdit = await fac.hasRole(unit.editor_role);
  root_element.querySelector("#updated").textContent = fac.updated(doc);
  await fac.editList(root_element.querySelector("#risks"), {
    doctype: "BU Update", name: row.name, table: "risks", canEdit,
    columns: [
      { fieldname: "severity", label: __("Severity"), fieldtype: "Select", options: ["HIGH", "MED", "LOW"], badge: true },
      { fieldname: "description", label: __("Risk"), fieldtype: "Small Text" },
    ],
  });
  await fac.editText(root_element.querySelector("#notes"), { doctype: "BU Update", name: row.name, fieldname: "notes", multiline: true, canEdit });
};
fac.periodPicker(root_element.querySelector("#period"), { options: ["NOV-26 F1", "OCT-26 F2"], value: "NOV-26 F1", onChange: show });
show("NOV-26 F1");
```

## Reading records

**`fac.list(doctype, { fields, filters, order_by, limit, parent_doctype })`** reads rows as `frappe.db.get_list` does, in Desk, beside the chat and on a personal page. It resolves the rows, or `null` when the server refuses this viewer the read (HTTP 403, a role that cannot read the doctype): no "Not permitted" dialog, no page error, no "Part of this page didn't load" warning. Any other failure, such as a misspelt field or a server error, rejects and is reported as for any other read, so never add `.catch(() => null)`. It reads every row unless you give `limit` (the default `limit` is 0, all rows), so cap a read that is not narrowed by an `in` filter. Use it whenever some viewers may not be able to read a doctype the page reads: in Desk a refused `frappe.db.get_list` opens a dialog over the page and never settles. Name the doctype as a string, `fac.list("Purchase Order", ...)`, so the publish check can say which roles cannot read it.

```js
const orders = await fac.list("Purchase Order", { fields: ["name", "schedule_date"], filters: { docstatus: 1 }, limit: 50 });
if (orders === null) root_element.querySelector("#po").textContent = __("Purchase Orders: not available to you");
```

## Tracker blocks

For a page about things moving through states (orders in production, tickets, projects), use the tracker blocks, not a hand-built table. They work in Desk, beside the chat and on a personal page. Decide whether the request fits the pattern, and how to read the data, with `get_skill("page-trackers")`. Every cell value is set as text: pass a string, a DOM node (from `fac.link`) or `{ text, sub, tone }`, never an HTML string.

**States and tones.** A stage state is exactly one of `done`, `current`, `warning`, `late`, `not_started`, `not_applicable`. A tone is exactly one of `neutral`, `ok`, `warn`, `danger`, `info`. The page must say what the states mean (see the legend).

- **`fac.summary(el, tiles, { onSelect })`** draws one tile per `{ key, label, value, note, tone }`. With `onSelect(key)` the tiles are buttons that act as filters: one is selected at a time, and `key` is `null` when the selected tile is clicked again. Tile keys are strings (`onSelect` receives `String(key)`), so use string keys in a row's `groups` and in `setFilter`. It returns `{ update(tiles), select(key) }`.
- **`fac.legend(el, items)`** draws a swatch and label per item `{ state, label }` (a stage colour) or `{ tone, label }` (a badge colour). An item with neither a known state nor a known tone draws a plain swatch. Always add one beside a stage strip.
- **`fac.stageCell({ label, status, days, norm })`** turns one stage of one record into the cell the strip draws. `status` is `"done"`, `"active"`, `"pending"` (not started) or anything else for `not_applicable`. For `"active"`, `days` is the days in stage and `norm` is `[expected, max]`: up to `expected` is `current`, above it up to `max` is `warning`, above `max` is `late`. Without a `norm` the stage stays `current`. It returns `{ state, text, detail, days, normText }`: `text` is what the strip shows ("13d", or "✓" for done), `normText` is "13d (norm 3/6)" for a column or label beside the strip, and `detail` is the tooltip sentence ("Weld: 13 days in stage (norm 3/6)").
- **`fac.rollUp(children, stages)`** folds a parent's children (each `{ cells }`, cells keyed by stage `key` as `fac.stageCell` returns them) into the parent's own `cells`: per stage the worst child's cell, `not_applicable` when no child has the stage. It also returns `current` (`{ key, label, days, normText }` of the least advanced child, or `null` when all are done), `linesDone` and `lines`.
- **`fac.rows(el, { lead, columns, rows, stages, expand, search, filter, emptyText })`** draws an expandable list, one row per business object. `lead` is `{ label }` for the title column; `columns` are `{ key, label, align }` for the trailing cells; `stages` are `[{ key, label }]` and draw the strip. Each row is `{ title, sub, meta, cells, values, groups, search, expandable, toggleLabel }`: `title` and `sub` may be a node from `fac.link`, `cells` is the strip (`{ [stageKey]: stageCell }`), `values` holds each column's value by `key`, `groups` lists the summary keys the row belongs to (the filter), and `search` is the text the search box matches (the title text by default). `expandable: true` with `expand(row)` shows a button, after the title, that calls `expand` once, on first open, and draws the child rows it resolves (same shape, plus `lines`, an array of nodes or text). A failed `expand` shows a message in that row and tries again on the next open. It returns `{ update(rows), setFilter(key) }`; `setFilter(null)` shows all. Options: `search: false` hides the search box and a string is its placeholder; the box matches `row.search`, else the title text, and a row must contain every typed word, in any case. `filter` is the group key selected at first, or `null`. A child's `lines` items are each a string, a node, or an array of parts that form one line. A wide strip scrolls sideways inside the block; on a phone, or in the page panel beside the chat, each row stacks instead, with every stage on a line of its own.
- **`fac.link(doctype, name, label)`** returns an anchor that opens the record in Desk in a new tab, wherever the page is shown. Never put a document name on the page without `fac.link`. In a personal page the link asks the chat to open the record, and only Desk record pages open. Pass `null` as the doctype when the viewer cannot read it: the name shows as plain text, not a link that leads to "no permission".

Mockup markup, with sample data and class names only (a mockup cannot run these helpers):

```html
<div class="mk-page">
  <div class="mk-summary">
    <div class="mk-tile mk-tone-danger"><div class="mk-tile-label">Late</div><div class="mk-tile-value">3</div><div class="mk-tile-note">past delivery date</div></div>
    <div class="mk-tile mk-tone-warn"><div class="mk-tile-label">At risk</div><div class="mk-tile-value">5</div></div>
    <div class="mk-tile mk-tone-ok is-selected"><div class="mk-tile-label">On track</div><div class="mk-tile-value">12</div></div>
  </div>
  <div class="mk-rows">
    <div class="mk-rows-head"><input class="mk-rows-search" type="search" placeholder="Search"></div>
    <div class="mk-rows-scroll">
      <div class="mk-row-group">
        <div class="mk-row">
          <div class="mk-row-lead"><div><div class="mk-row-title">SO-0001</div><div class="mk-row-sub">Acme Ltd</div></div><button class="mk-row-toggle">Lines</button></div>
          <div class="mk-strip" style="--mk-stages:3">
            <span class="mk-stage mk-stage-done">✓</span>
            <span class="mk-stage mk-stage-late">13d</span>
            <span class="mk-stage mk-stage-not_started"></span>
          </div>
          <div class="mk-row-cell"><span class="mk-badge mk-tone-danger">Late</span></div>
        </div>
        <div class="mk-row mk-row-child">...</div>
      </div>
    </div>
  </div>
  <div class="mk-legend">
    <span class="mk-legend-item"><span class="mk-stage mk-stage-late mk-legend-swatch"></span>Over norm</span>
  </div>
</div>
```

```js
const stages = [{ key: "cut", label: __("Cut") }, { key: "weld", label: __("Weld") }];
const cells = { cut: fac.stageCell({ label: __("Cut"), status: "done" }), weld: fac.stageCell({ label: __("Weld"), status: "active", days: 13, norm: [3, 6] }) };
const grid = fac.rows(root_element.querySelector("#orders"), {
  lead: { label: __("Order") },
  columns: [{ key: "status", label: __("Status") }],
  stages,
  rows: [{ title: fac.link("Sales Order", "SO-0001"), sub: "Acme Ltd", cells, values: { status: { text: __("Late"), tone: "danger" } }, groups: ["late"] }],
});
fac.summary(root_element.querySelector("#tiles"), [{ key: "late", label: __("Late"), value: 1, tone: "danger" }], { onSelect: (key) => grid.setFilter(key) });
fac.legend(root_element.querySelector("#legend"), [{ state: "late", label: __("Over norm") }, { state: "current", label: __("In stage") }]);
```

## Printing

The chat's page panel has a Download PDF button. It prints the page as it is drawn at that moment, charts included, in the kit's design:

- A4 portrait, or landscape when the page is wider than 900 px, with 12 mm margins. The suggested file name is the page title and today's date.
- The page prints in the light theme, whatever theme the user has. Shadows are dropped.
- A card, a table row and a chart are not split across sheets. A chart wider than the sheet is scaled down to fit.
