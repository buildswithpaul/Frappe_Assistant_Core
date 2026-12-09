# Tracker Pages

## Overview

A tracker page follows things moving through stages, such as open sales orders on their way through production: summary tiles the user acts on, one row per order with a stage strip against norms, and lines that open into their documents and name what blocks them. Build it from the site's own records with the tracker blocks (`get_skill("mockup-kit")`, "Tracker blocks"), never a fixed template. Its counts and days must agree with ERPNext: a page that looks rich but disagrees with the records is a failure. `fac-page` covers building and sharing the page, and `pages-in-chat` covers a personal page.

## When to use

- "An order tracker like this", "where is each open sales order in production", "which orders are late or at risk", "a page of work orders by operation", "track our projects by phase".
- Any page about business objects with an ordered sequence of stages, where the user acts on what is late, at risk or ready.

**Not for** a form people fill in, a report of figures (`get_skill("page-reports")`) or a meeting page (`mk-section` blocks, `get_skill("mockup-kit")`). Never force the tracker pattern on a request that is not about tracking. A list of things with a status but no ordered stages is a list with a status badge, not a stage strip.

## Workflow

1. **Derive the stages from the site.** Rows are the business objects, such as open Sales Orders (not fully delivered); their lines are the child rows. For production, the stages are the operations on the items' Work Orders in routing sequence (read `Work Order Operation` through its Work Order, or the BOM's or Routing's operations), framed by the stages ERPNext records outside operations wherever the site uses them:
   - material: required items transferred (`material_transferred_for_manufacturing` against `qty`), with shortages raised as Material Requests;
   - subcontracting: Subcontracting Orders for outside processing;
   - quality inspection: a Quality Inspection against the Job Card or the stock entry;
   - ready to ship: produced and accepted, not yet delivered;
   - shipped: delivered on a Delivery Note.
   Check each with `list_documents` before you rely on it. Leave out a stage the site never uses; a stage that does not apply to a line shows as not applicable.
2. **Propose norms from history.** No ERPNext field holds them. For each stage, find the typical days and the slow days that completed orders spent in it recently, and state the basis, such as the median and the 80th percentile of the last 90 days. When the site has too little history, fall back to the routing's operation times. Show the norms in the build plan for the user to confirm or change, and write them in the script as named constants (`NORMS`), so the user can later ask you to change one. A norm is `[expected, max]` days: up to `expected` is on track, past it is a warning, past `max` is over norm, shown as "13d (norm 3/6)".
3. **Plan it with a mockup** written with the tracker blocks' classes and sample data (`mk-summary`, `mk-rows`, `mk-strip`, `mk-legend`), as the build plan's `mockup_html`. Say on the page what late, at risk and on track mean.
4. **Roles.** List who the page is shared with, typically Sales, Manufacturing and Stock roles, and test the page with `test_page_as` once for each role, as a real user of it. A role that cannot read a doctype, such as Purchase Order, must see the page drawn, with that part shown as not available.

## Reading the data

- **One `frappe.db.get_list` per doctype** for all the visible orders, with an `in` filter on their names, such as `{ sales_order: ["in", names] }`. Never read inside a loop over rows: 200 orders must cost the same handful of reads as 2. Rows open into lines already read; `expand` resolves them without reading again.
- **Cap the open orders** read, at 200, ordered by delivery date, and say on the page that it reads at most 200 and when the cap is hit. Pass `limit` on every read: without it `get_list` returns only 20 rows. `limit: 0` reads every row, which is safe only behind an `in` filter on the capped orders.
- **Read child rows through the parent's child-table fields.** `frappe.client.get_list` refuses a child doctype, such as `Sales Order Item`, on its own. Name the child table's fields on the parent and filter on them with the four-part form, which gives one row per child row:

  ```js
  frappe.db.get_list("Delivery Note", {
    fields: ["name", "`tabDelivery Note Item`.so_detail as so_detail"],
    filters: [["Delivery Note", "docstatus", "=", 1], ["Delivery Note Item", "against_sales_order", "in", names]],
    limit: 0,
  });
  ```

  Verify the field syntax on the dev site with `list_documents` or a draft page first.
- **The links between documents:** Work Order `sales_order` and `sales_order_item`; Job Card `work_order`, `operation`, `sequence_id`, `status`, `actual_start_date`, `actual_end_date`; Delivery Note Item `against_sales_order` and `so_detail`; Material Request Item `sales_order`; Purchase Order Item `material_request` and `schedule_date`; Quality Inspection `reference_type` and `reference_name`. Count only submitted documents (`docstatus` 1), or drafts and submitted for Job Cards and inspections (`docstatus` below 2), never cancelled ones.
- **An unreadable doctype** (the read rejects with 403): catch each read on its own. That doctype's stages show as not available (a cell whose `detail` says so) and its names as plain text through `fac.link(null, name)`; the page keeps drawing every order.
- Days in stage count from the stage's start: the previous stage's completion, the Job Card's `actual_start_date`, or the order date for material. Take today from `frappe.datetime.get_today()`.

## Counting

- **Roll each order up from its lines with `fac.rollUp(`** `children, stages)`: per stage the worst line, the order's current stage and days from its least advanced line, and `linesDone` of `lines`. Build each line's cells with `fac.stageCell`.
- **Tiles** with `fac.summary(`, in this order:
  - Open: the open orders (not fully delivered).
  - Late, At risk and On track split the open orders with no overlap. Late: past its delivery date. At risk: not late, and some stage over its norm. On track: the rest. A stage in warning still counts as on track, and shows a Warning badge on its row.
  - Ready to ship: open orders with at least one line ready. It overlaps the three above.
  - Shipped: orders fully delivered in the last 3 days, a named constant (`SHIPPED_DAYS`). Selecting it reads and lists those orders; every other tile filters the open rows.
- **Percent done** is the share of item quantity delivered or ready, shown with "n/m lines" from `linesDone` and `lines`.
- **One row per order** with `fac.rows(`, never one row per child record at the top level. Its lines are the child rows.

## Blockers

A line names what holds it and the chain that will clear it, with the date it is due:

- material: the short item, its Material Request and the Purchase Order raised for it, with the PO's `schedule_date`; "no Purchase Order yet" when there is none;
- subcontracting: the Subcontracting Order;
- quality: the Quality Inspection and its status.

Every document name on the page goes through `fac.link(`, including customers and items. Never put a name on the page as text.

## The worked example

Built only from the blocks. Adapt it to the site: its stages, norms and the documents it reads come from steps 1 and 2, not from this example.

```html tracker-example
<div class="mk-page">
  <div class="mk-section" data-title="Open orders">
    <div id="tiles"></div>
    <p id="rules" class="mk-section-meta"></p>
    <p id="cap" class="mk-section-meta"></p>
    <div id="orders"></div>
    <div id="legend"></div>
  </div>
</div>
```

```js tracker-example
// Stages, norms and limits for this site, derived from its records and confirmed by the user.
const OPERATIONS = ["Cutting", "Welding"]; // Work Order operations, in routing sequence
// [expected, max] days in stage: median and 80th percentile of orders completed in the last 90 days
const NORMS = { material: [3, 6], Cutting: [2, 4], Welding: [3, 5], quality: [1, 2], ready: [2, 4] };
const CAP = 200; // open orders read at most
const SHIPPED_DAYS = 3; // the Shipped tile counts orders fully delivered in this many days
const today = frappe.datetime.get_today();

const STAGES = [
  { key: "material", label: __("Material") },
  ...OPERATIONS.map((op) => ({ key: op, label: __(op) })),
  { key: "quality", label: __("Quality") },
  { key: "ready", label: __("Ready to ship") },
  { key: "shipped", label: __("Shipped") },
];
const DAY = 864e5;
const $ = (selector) => root_element.querySelector(selector);
const daysSince = (date) => Math.round((Date.parse(today) - Date.parse(String(date).slice(0, 10))) / DAY);
const daysBefore = (n) => new Date(Date.parse(today) - n * DAY).toISOString().slice(0, 10);
const byKey = (list, key) => list && list.reduce((map, row) => ((map[row[key]] ||= []).push(row), map), {});
const child = (table, field, as = field) => `\`tab${table}\`.${field} as ${as}`;
// One read per doctype for every visible order. A refused read gives null: that doctype's stages
// and links show as not available, and the page keeps drawing.
const read = (doctype, fields, filters, more = {}) =>
  frappe.db.get_list(doctype, { fields, filters, limit: 0, ...more }).catch(() => null);
const link = (doctype, readable, name) => fac.link(readable ? doctype : null, name);
const label = (key) => STAGES.find((s) => s.key === key).label;
const cell = (key, status, since) =>
  fac.stageCell({ label: label(key), status, days: since ? daysSince(since) : 0, norm: NORMS[key] });
const unknown = (key) => ({ ...cell(key, "na"), text: "?", detail: __("{0}: not available to you", [label(key)]) });
const isActive = (c) => ["current", "warning", "late"].includes(c.state);
const stageValue = (current) => (current ? { text: current.label, sub: current.normText } : __("Delivered"));

function lineCells(order, line, wo, d) {
  const cells = { shipped: cell("shipped", line.delivered_qty >= line.qty ? "done" : "pending") };
  const before = ["material", ...OPERATIONS, "quality"];
  if (line.delivered_qty >= line.qty) {
    for (const key of before) cells[key] = cell(key, wo ? "done" : "na");
    return { ...cells, ready: cell("ready", "done") };
  }
  if (!d.wos) {
    for (const key of [...before, "ready"]) cells[key] = unknown(key);
    return cells;
  }
  if (!wo) {
    // A line shipped from stock skips production and waits to ship from the order date.
    for (const key of before) cells[key] = cell(key, "na");
    return { ...cells, ready: cell("ready", "active", order.transaction_date) };
  }
  const materialDone = wo.material_transferred_for_manufacturing >= wo.qty;
  cells.material = cell("material", materialDone ? "done" : "active", order.transaction_date);
  const cards = d.cards && (d.cards[wo.name] || []);
  let opsDone = materialDone;
  let lastEnd = null;
  for (const op of OPERATIONS) {
    const card = cards?.find((c) => c.operation === op);
    if (!cards) cells[op] = unknown(op);
    else if (!card) cells[op] = cell(op, "na");
    else if (card.status === "Completed") cells[op] = cell(op, "done");
    else cells[op] = cell(op, card.actual_start_date ? "active" : "pending", card.actual_start_date);
    if (!cards || (card && card.status !== "Completed")) opsDone = false;
    if (card?.status === "Completed" && (!lastEnd || card.actual_end_date > lastEnd)) lastEnd = card.actual_end_date;
  }
  const inspections = d.qis && (cards || []).flatMap((c) => d.qis[c.name] || []);
  const accepted = inspections?.some((q) => q.docstatus === 1 && q.status === "Accepted");
  if (!inspections) cells.quality = unknown("quality");
  else cells.quality = accepted ? cell("quality", "done") : cell("quality", opsDone ? "active" : "pending", lastEnd);
  const produced = wo.produced_qty >= wo.qty && (accepted || !inspections);
  cells.ready = produced ? cell("ready", "active", wo.actual_end_date) : cell("ready", "pending");
  return cells;
}

function lineDocs(order, line, wo, cells, d) {
  const docs = [];
  if (wo) docs.push([__("Work Order:"), " ", link("Work Order", d.wos, wo.name), " ", __(wo.status)]);
  if (wo && !["done", "not_applicable"].includes(cells.material.state)) {
    if (!d.mrs) docs.push(__("Material Requests: not available to you"));
    for (const request of d.mrs?.[order.name] || []) {
      const po = d.pos?.[request.name]?.sort((a, b) => (a.schedule_date < b.schedule_date ? -1 : 1))[0];
      const chain = !d.pos
        ? [__("Purchase Order not available to you")]
        : po
          ? [link("Purchase Order", d.pos, po.name), " ", __("due {0}", [frappe.datetime.str_to_user(po.schedule_date)])]
          : [__("no Purchase Order yet")];
      docs.push([__("Short:"), " ", fac.link("Item", request.item_code), " ", link("Material Request", d.mrs, request.name), " → ", ...chain]);
    }
  }
  const cards = (wo && d.cards?.[wo.name]) || [];
  for (const q of cards.flatMap((c) => d.qis?.[c.name] || [])) {
    docs.push([__("Quality Inspection:"), " ", link("Quality Inspection", d.qis, q.name), " ", __(q.status)]);
  }
  for (const note of d.dns?.[line.item_row] || []) docs.push([__("Delivery Note:"), " ", link("Delivery Note", d.dns, note.name)]);
  return docs;
}

function orderRow(order, lines, d) {
  const children = lines.map((line) => {
    const wo = d.wos?.[line.item_row]?.[0];
    const cells = lineCells(order, line, wo, d);
    const ready = isActive(cells.ready);
    const doneQty = ready ? line.qty : Math.min(line.qty, line.delivered_qty);
    const current = fac.rollUp([{ cells }], STAGES).current;
    return { title: fac.link("Item", line.item_code), cells, ready, doneQty, qty: line.qty, values: { stage: stageValue(current) }, lines: lineDocs(order, line, wo, cells, d) };
  });
  const roll = fac.rollUp(children, STAGES);
  const states = Object.values(roll.cells).map((c) => c.state);
  const late = order.delivery_date < today;
  const atRisk = !late && states.includes("late");
  const [text, tone, group] = late ? [__("Late"), "danger", "late"] : atRisk ? [__("At risk"), "warn", "at_risk"]
    : states.includes("warning") ? [__("Warning"), "warn", "on_track"] : [__("On track"), "ok", "on_track"];
  const qty = children.reduce((sum, c) => sum + c.qty, 0);
  const pct = qty ? Math.round((100 * children.reduce((sum, c) => sum + c.doneQty, 0)) / qty) : 0;
  return {
    title: fac.link("Sales Order", order.name), sub: fac.link("Customer", order.customer), cells: roll.cells,
    values: { due: frappe.datetime.str_to_user(order.delivery_date), stage: stageValue(roll.current), status: { text, tone },
      done: { text: `${pct}%`, sub: __("{0}/{1} lines", [roll.linesDone, roll.lines]) } },
    groups: ["open", group, ...(children.some((c) => c.ready) ? ["ready"] : [])],
    search: `${order.name} ${order.customer}`, expandable: true, children,
  };
}

async function draw() {
  const open = await read("Sales Order", ["name", "customer", "transaction_date", "delivery_date"],
    { docstatus: 1, per_delivered: ["<", 100], status: ["not in", ["Closed", "On Hold"]] },
    { order_by: "delivery_date asc", limit: CAP + 1 });
  if (!open) return ($("#orders").textContent = __("You can't read Sales Orders, so there is nothing to track."));
  const orders = open.slice(0, CAP);
  const names = orders.map((o) => o.name);
  $("#cap").textContent = open.length > CAP
    ? __("Showing the first {0} open orders by delivery date; more are open.", [CAP])
    : __("Reads up to {0} open orders.", [CAP]);
  const [lines, wos, dns, mrs, recent] = await Promise.all([
    read("Sales Order", ["name", child("Sales Order Item", "name", "item_row"), child("Sales Order Item", "item_code"),
      child("Sales Order Item", "qty"), child("Sales Order Item", "delivered_qty")], [["Sales Order", "name", "in", names]]),
    read("Work Order", ["name", "sales_order_item", "status", "qty", "produced_qty", "material_transferred_for_manufacturing",
      "actual_end_date"], { docstatus: 1, sales_order: ["in", names] }),
    read("Delivery Note", ["name", child("Delivery Note Item", "so_detail")],
      [["Delivery Note", "docstatus", "=", 1], ["Delivery Note Item", "against_sales_order", "in", names]]),
    read("Material Request", ["name", child("Material Request Item", "item_code"), child("Material Request Item", "sales_order")],
      [["Material Request", "docstatus", "=", 1], ["Material Request Item", "sales_order", "in", names]]),
    read("Delivery Note", [child("Delivery Note Item", "against_sales_order", "sales_order")],
      [["Delivery Note", "docstatus", "=", 1], ["Delivery Note", "posting_date", ">=", daysBefore(SHIPPED_DAYS)]]),
  ]);
  const shippedNames = [...new Set((recent || []).map((r) => r.sales_order).filter(Boolean))];
  const [cards, pos, shipped] = await Promise.all([
    wos && read("Job Card", ["name", "work_order", "operation", "sequence_id", "status", "actual_start_date", "actual_end_date"],
      { docstatus: ["<", 2], work_order: ["in", wos.map((w) => w.name)] }, { order_by: "sequence_id asc" }),
    mrs && read("Purchase Order", ["name", child("Purchase Order Item", "material_request"), child("Purchase Order Item", "schedule_date")],
      [["Purchase Order", "docstatus", "=", 1], ["Purchase Order Item", "material_request", "in", mrs.map((m) => m.name)]]),
    read("Sales Order", ["name", "customer", "delivery_date"], { name: ["in", shippedNames], per_delivered: [">=", 100] }),
  ]);
  const qis = cards && await read("Quality Inspection", ["name", "reference_name", "status", "docstatus"],
    { reference_type: "Job Card", docstatus: ["<", 2], reference_name: ["in", cards.map((c) => c.name)] });
  const d = { wos: byKey(wos, "sales_order_item"), cards: byKey(cards, "work_order"), qis: byKey(qis, "reference_name"),
    dns: byKey(dns, "so_detail"), mrs: byKey(mrs, "sales_order"), pos: byKey(pos, "material_request") };
  const linesOf = byKey(lines || [], "name");
  const openRows = orders.map((o) => orderRow(o, linesOf[o.name] || [], d));
  const shippedRows = (shipped || []).map((o) => ({ title: fac.link("Sales Order", o.name), sub: fac.link("Customer", o.customer),
    values: { due: frappe.datetime.str_to_user(o.delivery_date), status: { text: __("Shipped"), tone: "ok" } }, groups: ["shipped"] }));

  const grid = fac.rows($("#orders"), {
    lead: { label: __("Order") }, stages: STAGES, rows: openRows, expand: (row) => Promise.resolve(row.children),
    columns: [{ key: "due", label: __("Due") }, { key: "stage", label: __("Stage") }, { key: "status", label: __("Status") },
      { key: "done", label: __("Done"), align: "end" }],
  });
  const count = (key) => openRows.filter((r) => r.groups.includes(key)).length;
  fac.summary($("#tiles"), [
    { key: "open", label: __("Open"), value: openRows.length, tone: "neutral" },
    { key: "on_track", label: __("On track"), value: count("on_track"), tone: "ok" },
    { key: "at_risk", label: __("At risk"), value: count("at_risk"), note: __("a stage over its norm"), tone: "warn" },
    { key: "late", label: __("Late"), value: count("late"), note: __("past delivery date"), tone: "danger" },
    { key: "ready", label: __("Ready to ship"), value: count("ready"), tone: "info" },
    { key: "shipped", label: __("Shipped"), value: shippedRows.length, note: __("last {0} days", [SHIPPED_DAYS]), tone: "neutral" },
  ], { onSelect: (key) => {
    grid.update(key === "shipped" ? shippedRows : openRows);
    grid.setFilter(key === "shipped" ? null : key);
  } });
  $("#rules").textContent = __("Late: past its delivery date. At risk: a stage over its norm (days expected/max). On track: the rest; a stage past its expected days shows Warning.");
  fac.legend($("#legend"), [
    { state: "done", label: __("Done") }, { state: "current", label: __("In stage, within norm") },
    { state: "warning", label: __("Past expected days") }, { state: "late", label: __("Over norm") },
    { state: "not_started", label: __("Not started") }, { state: "not_applicable", label: __("Not applicable or not available") },
  ]);
}

draw();
```

## Anti-patterns

- One row per Sales Order Item at the top level, or a hand-built table instead of the blocks.
- A `get_list` inside a loop over orders or lines, or a read with no `limit`.
- Norms typed in without a basis, or not shown to the user in the build plan.
- Counting a warning stage as at risk, or counting a late order again as at risk.
- A page that stops drawing, or draws 0, when one doctype is refused.
- A document name shown as text instead of through `fac.link`.
