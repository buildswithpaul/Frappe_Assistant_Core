# Tracker Pages

## Overview

A tracker page follows things moving through stages, such as open sales orders on their way through production: summary tiles the user acts on, one row per order with a stage strip against norms, and lines that open into their documents and name what blocks them. Build it from the site's own records with the tracker blocks (`get_skill("mockup-kit")`, "Tracker blocks"), never a fixed template. Its counts and days must agree with ERPNext: a page that looks rich but disagrees with the records is a failure. `fac-page` covers building and sharing the page, and `pages-in-chat` covers a personal page.

## When to use

- "An order tracker like this", "where is each open sales order in production", "which orders are late or at risk", "a page of work orders by operation", "track our projects by phase".
- Any page about business objects with an ordered sequence of stages, where the user acts on what is late, at risk or ready.

**Not for** a form people fill in, a report of figures (`get_skill("page-reports")`) or a meeting page (`mk-section` blocks, `get_skill("mockup-kit")`). Never force the tracker pattern on a request that is not about tracking. A list of things with a status but no ordered stages is a list with a status badge, not a stage strip.

## Workflow

1. **Derive the stages from the site.** Rows are the business objects, such as open Sales Orders (not fully delivered); their lines are the child rows. For production, the stages are the operations on the items' Work Orders in routing sequence (read `Work Order Operation` through its Work Order, or the BOM's or Routing's operations), framed by the stages ERPNext records outside operations wherever the site uses them:
   - material: required items transferred (`material_transferred_for_manufacturing` against `qty`), with shortages raised as Material Requests. A backflush Work Order (`skip_transfer` set) never transfers material, so its material is done once its first operation starts or the Work Order is In Process or Completed;
   - subcontracting: Subcontracting Orders for outside processing;
   - quality inspection: a Quality Inspection against the Job Card or the stock entry. It applies to a line only when an inspection exists for it: a line with no inspection skips quality (not applicable). If the site must inspect every item, read the Item's `inspection_required_before_delivery` instead;
   - ready to ship: produced (and accepted where inspected), not yet delivered. A line with no Work Order ships from stock: it is ready only when one batched `Bin` read shows the line's `warehouse` holds what is left to deliver (`actual_qty` against `qty - delivered_qty`). Otherwise its ready stage is not started and adds nothing to percent done. Count no days for a stock line: nothing records when it became ready;
   - shipped: delivered on a Delivery Note.
   Check each with `list_documents` before you rely on it. Leave out a stage the site never uses; a stage that does not apply to a line shows as not applicable.
2. **Propose norms from history.** No ERPNext field holds them. For each stage, find the typical days and the slow days that completed orders spent in it recently, and state the basis, such as the median and the 80th percentile of the last 90 days. Measure each stage the way the page counts its days (see "Days in stage" below): an operation from the previous operation's end, queue included, to its own Job Card's end; never a Job Card's working time, which is minutes where the page counts days. Completed Job Cards carry `actual_start_date` and `actual_end_date`: read those of the last 90 days with `work_order`, `operation` and `sequence_id`, order each Work Order's cards by `sequence_id`, and count each operation's days from the previous card's end (the first operation's from its own start) to its own end, whole days, at least 1. A card that starts and ends on the same day is history, not missing data. Say the site has too little history only when that read finds fewer than 5 completed cards for an operation, and then fall back to the routing's operation times, rounded up to whole days, and say so. Show the norms in the build plan for the user to confirm or change. Wait for the user to confirm the norms before you build the page: a page published first and checked after shows everyone figures nobody agreed. Write them in the script as named constants (`NORMS`), so the user can later ask you to change one. A norm is `[expected, max]` days: up to `expected` is on track, past it is a warning, past `max` is over norm, shown as "13d (norm 3/6)".
3. **Plan it with a mockup** written with the tracker blocks' classes and sample data (`mk-summary`, `mk-rows`, `mk-strip`, `mk-legend`), as the build plan's `mockup_html`. Say on the page what late, at risk and on track mean.
4. **Roles.** Share it with exactly the roles the user named. If the request names none, or a role seems missing (say, a manager role for people who chase the orders), ask before you add one, and list the roles in the build plan. Test the page with `test_page_as` once for each role, as a real user of it. A role that cannot read a doctype, such as Purchase Order, must see the page drawn, with that part shown as not available. A role that cannot read the tracked doctype itself (Sales Order, for a Manufacturing User under standard roles) cannot use the page: it shows one line saying so, as the example does, and you never build a second way to list them from another doctype. Tell the user which role it is and let them choose: grant that read, or leave the role out of the sharing.

## Reading the data

- **Read with `fac.list(`** (`get_skill("mockup-kit")`, "Reading records"), never `frappe.db.get_list`: a tracker is shared with roles that cannot read some of its doctypes, and on Desk a refused `frappe.db.get_list` opens a "Not permitted" dialog and never settles, so the page stops drawing. `fac.list` resolves `null` for a refused read, with no dialog and no page error; any other failure rejects and is reported, so never add `.catch(() => null)`.
- **One `fac.list` per doctype** for all the visible orders, with an `in` filter on their names, such as `{ sales_order: ["in", names] }`. Never read inside a loop over rows: 200 orders must cost the same handful of reads as 2. Rows open into lines already read; `expand` resolves them without reading again.
- **Cap the open orders** read, at 200, ordered by delivery date, and say on the page that it reads at most 200 and when the cap is hit. `fac.list` reads every row unless `limit` says otherwise, which is safe only behind an `in` filter on the capped orders: give the open-orders read and any date-window read a `limit`.
- **Read child rows through the parent's child-table fields.** `frappe.client.get_list` refuses a child doctype, such as `Sales Order Item`, on its own. Name the child table's fields on the parent and filter on them with the four-part form, which gives one row per child row:

  ```js
  fac.list("Delivery Note", {
    fields: ["name", "`tabDelivery Note Item`.so_detail as so_detail"],
    filters: [["Delivery Note", "docstatus", "=", 1], ["Delivery Note Item", "against_sales_order", "in", names]],
  });
  ```

  Verify the field syntax on the dev site with `list_documents` or a draft page first.
- **The links between documents:** Sales Order Item `item_code`, `warehouse`, `qty`, `delivered_qty`; Work Order `sales_order`, `sales_order_item` and `skip_transfer`; Bin `item_code`, `warehouse` and `actual_qty`; Job Card `work_order`, `operation`, `sequence_id`, `status`, `actual_start_date`, `actual_end_date`; Delivery Note `is_return` (leave returns out) and Delivery Note Item `against_sales_order` and `so_detail`; Material Request `status` and `material_request_type`, and Material Request Item `name`, `item_code` and `sales_order`; Purchase Order Item `material_request_item` (the request line it orders) and `schedule_date`; Quality Inspection `reference_type` and `reference_name`. Count only submitted documents (`docstatus` 1), or drafts and submitted for Job Cards and inspections (`docstatus` below 2), never cancelled ones.
- **An unreadable doctype** (`fac.list` resolves `null`): that doctype's stages show as not available (a cell whose `detail` says so) and its names as plain text through `fac.link(null, name)`; the page keeps drawing every order. When the tracked doctype itself, or its lines, cannot be read, the page shows one line saying what cannot be read, never "Delivered", "On track" or 0%. The tiles degrade too: when Delivery Notes are refused, Shipped shows no number, with the note "not available", never 0; an order with a stage the viewer cannot read (a refused Work Order, Job Card, inspection or Bin read) is Unknown, not On track, and the page says so. Its Stage column says the stage is not available: `rollUp` passes over a stage it cannot see, so never let it name a later stage such as Shipped.
- Days in stage count from the stage's start: the order date for material; the Job Card's `actual_start_date` for an operation in progress. An operation not yet started waits from the previous operation's end, and that queue counts against its norm; quality likewise waits from the last operation's end. The first operation's queue has no recorded start, so it shows as not started until its Job Card starts. Take today from `frappe.datetime.get_today()`.

## Counting

- **Roll each order up from its lines with `fac.rollUp(`** `children, stages)`: per stage the worst line, the order's current stage and days from its least advanced line, and `linesDone` of `lines`. Build each line's cells with `fac.stageCell`.
- **Tiles** with `fac.summary(`, in this order:
  - Open: the open orders (not fully delivered).
  - Late, At risk and On track split the open orders with no overlap. Late: past its delivery date. At risk: not late, and some stage over its norm. On track: the rest. A stage in warning still counts as on track, and shows a Warning badge on its row. A Late order is Late and an At risk order is At risk even with a stage the viewer cannot read; an order otherwise on track with a stage the viewer cannot read is Unknown: in none of the three, with an Unknown badge.
  - Ready to ship: open orders with at least one line ready. It overlaps the three above.
  - Shipped: orders fully delivered in the last 3 days, today included, a named constant (`SHIPPED_DAYS`): orders now fully delivered with a Delivery Note whose `posting_date` is after today minus `SHIPPED_DAYS`. Read that window's Delivery Notes newest first with a `limit`, and say when it is hit. The example reads these orders at load for the tile's number; selecting the tile lists them, and every other tile filters the open rows.
- **Percent done** is the share of item quantity delivered or ready, shown with "n/m lines" from `linesDone` and `lines`.
- **One row per order** with `fac.rows(`, never one row per child record at the top level. Its lines are the child rows.

## Blockers

A line names what holds it and the chain that will clear it, with the date it is due:

- material: the order's open purchase Material Requests (`material_request_type` Purchase; status not Received, Stopped, Cancelled, Issued, Transferred or Manufactured) with their item, on each of the order's lines still in material, and the Purchase Order raised for that request line (Purchase Order Item `material_request_item` against Material Request Item `name`), with its `schedule_date`; "no Purchase Order yet" when that line has none, even if the request's other items are ordered. A request is linked to the Sales Order, not to the order's line, so it names an item the order needs; it does not prove this line's own item is short. Label it "Material request", not "short";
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
const CAP = 200; // open orders, and the window's delivery lines, read at most
const SHIPPED_DAYS = 3; // Shipped counts orders fully delivered in the last 3 days, today included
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
// One fac.list per doctype for every visible order. A refused read gives null: that doctype's
// stages and links show as not available, and the page keeps drawing. Any other failure rejects.
// Each read names its doctype in the call, so the publish check can say who cannot read it.
const link = (doctype, readable, name) => fac.link(readable ? doctype : null, name);
const label = (key) => STAGES.find((s) => s.key === key).label;
const cell = (key, status, since) =>
  fac.stageCell({ label: label(key), status, days: since ? daysSince(since) : 0, norm: NORMS[key] });
const unknown = (key) => ({
  ...cell(key, "na"), text: "?", unknown: true, detail: __("{0}: not available to you", [label(key)]),
});
// Nothing records when a stock line became ready, so it shows no days.
const inStock = () => ({
  ...fac.stageCell({ label: label("ready"), status: "active" }), text: __("In stock"), normText: __("In stock"),
  detail: __("{0}: in stock, not yet delivered", [label("ready")]),
});
const isActive = (c) => ["current", "warning", "late"].includes(c.state);
// rollUp passes over a stage the viewer cannot read, so a line with one before its current stage
// would name a later stage (even Shipped). Its stage is not available instead.
const blindBefore = (cells, current) =>
  STAGES.slice(0, current ? STAGES.findIndex((s) => s.key === current.key) : STAGES.length)
    .some((s) => cells[s.key]?.unknown);
// A current stage that has not started (no stock, a queue with no recorded start) says so.
const stageValue = (current, blind, cells) => {
  if (blind) return { text: "?", sub: __("Stage not available to you") };
  if (!current) return __("Delivered");
  const waiting = cells[current.key]?.state === "not_started";
  return { text: current.label, sub: waiting ? __("not started") : current.normText };
};

function lineCells(order, line, wo, d) {
  const delivered = line.delivered_qty >= line.qty;
  const cells = { shipped: cell("shipped", delivered ? "done" : "pending") };
  const before = ["material", ...OPERATIONS, "quality"];
  if (delivered) {
    for (const key of before) cells[key] = cell(key, wo ? "done" : "na");
    return { ...cells, ready: cell("ready", "done") };
  }
  if (!d.wos) {
    for (const key of [...before, "ready"]) cells[key] = unknown(key);
    return cells;
  }
  if (!wo) {
    // Shipped from stock: ready while the line's warehouse holds what is left to deliver.
    for (const key of before) cells[key] = cell(key, "na");
    const stock = d.bins?.[`${line.item_code}|${line.warehouse}`]?.[0]?.actual_qty || 0;
    const ready = !d.bins ? unknown("ready") : stock >= line.qty - line.delivered_qty ? inStock() : cell("ready", "pending");
    return { ...cells, ready };
  }
  const cards = d.cards && (d.cards[wo.name] || []);
  // A backflush Work Order (skip_transfer) never transfers material: it is done once work starts.
  const started = wo.status !== "Not Started" || (cards || []).some((c) => c.actual_start_date);
  const materialDone = wo.skip_transfer ? started : wo.material_transferred_for_manufacturing >= wo.qty;
  cells.material = cell("material", materialDone ? "done" : "active", order.transaction_date);
  let previousDone = materialDone;
  let previousEnd = null; // the first operation's queue has no recorded start
  for (const op of OPERATIONS) {
    const card = cards?.find((c) => c.operation === op);
    if (!cards) cells[op] = unknown(op);
    else if (!card) cells[op] = cell(op, "na");
    else if (card.status === "Completed") cells[op] = cell(op, "done");
    else {
      // Not started yet: it waits from the previous operation's end, and the queue counts.
      const since = card.actual_start_date || (previousDone && previousEnd);
      cells[op] = cell(op, since ? "active" : "pending", since);
    }
    if (card?.status === "Completed") previousEnd = card.actual_end_date;
    else if (card || !cards) previousDone = false;
  }
  // Quality applies only to a line with an inspection, here against its Job Cards.
  const inspections = d.qis && (cards || []).flatMap((c) => d.qis[c.name] || []);
  const accepted = inspections?.some((q) => q.docstatus === 1 && q.status === "Accepted");
  if (!inspections) cells.quality = unknown("quality");
  else if (!inspections.length) cells.quality = cell("quality", "na");
  else cells.quality = accepted ? cell("quality", "done") : cell("quality", previousDone ? "active" : "pending", previousEnd);
  const produced = wo.produced_qty >= wo.qty && (accepted || !inspections?.length);
  cells.ready = produced ? cell("ready", "active", wo.actual_end_date) : cell("ready", "pending");
  return cells;
}

function lineDocs(order, line, wo, cells, d) {
  const docs = [];
  if (wo) docs.push([__("Work Order:"), " ", link("Work Order", d.wos, wo.name), " ", __(wo.status)]);
  if (wo && !["done", "not_applicable"].includes(cells.material.state)) {
    // A request belongs to the order, not the line: it names an item the order still needs.
    if (!d.mrs) docs.push(__("Material Requests: not available to you"));
    for (const request of d.mrs?.[order.name] || []) {
      // The Purchase Order raised for this request line, not just for the request.
      const po = d.pos?.[request.mr_item]?.sort((a, b) => (a.schedule_date < b.schedule_date ? -1 : 1))[0];
      const due = po && __("due {0}", [frappe.datetime.str_to_user(po.schedule_date)]);
      const chain = !d.pos ? [__("Purchase Order not available to you")]
        : po ? [link("Purchase Order", d.pos, po.name), " ", due] : [__("no Purchase Order yet")];
      docs.push([__("Material request for"), " ", fac.link("Item", request.item_code), ": ",
        link("Material Request", d.mrs, request.name), " → ", ...chain]);
    }
  }
  const cards = (wo && d.cards?.[wo.name]) || [];
  for (const q of cards.flatMap((c) => d.qis?.[c.name] || [])) {
    docs.push([__("Quality Inspection:"), " ", link("Quality Inspection", d.qis, q.name), " ", __(q.status)]);
  }
  for (const note of d.dns?.[line.item_row] || []) {
    docs.push([__("Delivery Note:"), " ", link("Delivery Note", d.dns, note.name)]);
  }
  return docs;
}

function orderRow(order, lines, d) {
  const children = lines.map((line) => {
    const wo = d.wos?.[line.item_row]?.[0];
    const cells = lineCells(order, line, wo, d);
    const ready = isActive(cells.ready);
    const doneQty = ready ? line.qty : Math.min(line.qty, line.delivered_qty);
    const current = fac.rollUp([{ cells }], STAGES).current;
    const blind = blindBefore(cells, current);
    return { title: fac.link("Item", line.item_code), cells, ready, doneQty, qty: line.qty, blind,
      values: { stage: stageValue(current, blind, cells) }, lines: lineDocs(order, line, wo, cells, d) };
  });
  const roll = fac.rollUp(children, STAGES);
  const states = Object.values(roll.cells).map((c) => c.state);
  const unread = children.some((c) => Object.values(c.cells).some((x) => x.unknown));
  const late = order.delivery_date < today;
  const [text, tone, group] = late ? [__("Late"), "danger", "late"]
    : states.includes("late") ? [__("At risk"), "warn", "at_risk"]
    : unread ? [__("Unknown"), "neutral", "unknown"]
    : states.includes("warning") ? [__("Warning"), "warn", "on_track"] : [__("On track"), "ok", "on_track"];
  const qty = children.reduce((sum, c) => sum + c.qty, 0);
  const pct = qty ? Math.round((100 * children.reduce((sum, c) => sum + c.doneQty, 0)) / qty) : 0;
  return {
    title: fac.link("Sales Order", order.name), sub: fac.link("Customer", order.customer), cells: roll.cells,
    values: {
      due: frappe.datetime.str_to_user(order.delivery_date), stage: stageValue(roll.current, children.some((c) => c.blind), roll.cells),
      status: { text, tone },
      done: { text: `${pct}%`, sub: __("{0}/{1} lines", [roll.linesDone, roll.lines]) },
    },
    groups: ["open", group, ...(children.some((c) => c.ready) ? ["ready"] : [])],
    search: `${order.name} ${order.customer}`, expandable: true, children,
  };
}

async function draw() {
  const open = await fac.list("Sales Order", {
    fields: ["name", "customer", "transaction_date", "delivery_date"],
    filters: { docstatus: 1, per_delivered: ["<", 100], status: ["not in", ["Closed", "On Hold"]] },
    order_by: "delivery_date asc", limit: CAP + 1,
  });
  if (!open) return ($("#orders").textContent = __("You can't read Sales Orders, so there is nothing to track."));
  const orders = open.slice(0, CAP);
  const names = orders.map((o) => o.name);
  const item = (field, as) => child("Sales Order Item", field, as);
  const [lines, wos, dns, mrs, recent] = await Promise.all([
    fac.list("Sales Order", {
      fields: ["name", item("name", "item_row"), item("item_code"), item("warehouse"), item("qty"), item("delivered_qty")],
      filters: [["Sales Order", "name", "in", names]],
    }),
    fac.list("Work Order", {
      fields: ["name", "sales_order_item", "status", "qty", "produced_qty", "skip_transfer",
        "material_transferred_for_manufacturing", "actual_end_date"],
      filters: { docstatus: 1, sales_order: ["in", names] },
    }),
    fac.list("Delivery Note", {
      fields: ["name", child("Delivery Note Item", "so_detail")],
      filters: [["Delivery Note", "docstatus", "=", 1], ["Delivery Note", "is_return", "=", 0],
        ["Delivery Note Item", "against_sales_order", "in", names]],
    }),
    fac.list("Material Request", {
      fields: ["name", child("Material Request Item", "name", "mr_item"), child("Material Request Item", "item_code"),
        child("Material Request Item", "sales_order")],
      filters: [["Material Request", "docstatus", "=", 1], ["Material Request", "material_request_type", "=", "Purchase"],
        ["Material Request", "status", "not in", ["Received", "Stopped", "Cancelled", "Issued", "Transferred", "Manufactured"]],
        ["Material Request Item", "sales_order", "in", names]],
    }),
    fac.list("Delivery Note", {
      fields: [child("Delivery Note Item", "against_sales_order", "sales_order")],
      filters: [["Delivery Note", "docstatus", "=", 1], ["Delivery Note", "is_return", "=", 0],
        ["Delivery Note", "posting_date", ">", daysBefore(SHIPPED_DAYS)]],
      order_by: "posting_date desc", limit: CAP,
    }),
  ]);
  // Without the orders' lines there is no stage, percent or status to show for any of them.
  if (!lines) return ($("#orders").textContent = __("You can't read the Sales Orders' lines, so there is nothing to track."));
  $("#cap").textContent = open.length > CAP
    ? __("Showing the first {0} open orders by delivery date; more are open.", [CAP])
    : __("Reads up to {0} open orders.", [CAP]);
  const made = new Set((wos || []).map((w) => w.sales_order_item));
  const fromStock = lines.filter((l) => !made.has(l.item_row) && l.delivered_qty < l.qty);
  const shippedNames = [...new Set((recent || []).map((r) => r.sales_order).filter(Boolean))];
  const [cards, pos, bins, shipped] = await Promise.all([
    wos && fac.list("Job Card", {
      fields: ["name", "work_order", "operation", "sequence_id", "status", "actual_start_date", "actual_end_date"],
      filters: { docstatus: ["<", 2], work_order: ["in", wos.map((w) => w.name)] }, order_by: "sequence_id asc",
    }),
    mrs && fac.list("Purchase Order", {
      fields: ["name", child("Purchase Order Item", "material_request_item"), child("Purchase Order Item", "schedule_date")],
      filters: [["Purchase Order", "docstatus", "=", 1],
        ["Purchase Order Item", "material_request_item", "in", mrs.map((m) => m.mr_item)]],
    }),
    wos && fac.list("Bin", {
      fields: ["item_code", "warehouse", "actual_qty"],
      filters: { item_code: ["in", fromStock.map((l) => l.item_code)], warehouse: ["in", fromStock.map((l) => l.warehouse)] },
    }),
    fac.list("Sales Order", {
      fields: ["name", "customer", "delivery_date"], filters: { name: ["in", shippedNames], per_delivered: [">=", 100] },
    }),
  ]);
  const qis = cards && await fac.list("Quality Inspection", {
    fields: ["name", "reference_name", "status", "docstatus"],
    filters: { reference_type: "Job Card", docstatus: ["<", 2], reference_name: ["in", cards.map((c) => c.name)] },
  });
  const d = {
    wos: byKey(wos, "sales_order_item"), cards: byKey(cards, "work_order"), qis: byKey(qis, "reference_name"),
    dns: byKey(dns, "so_detail"), mrs: byKey(mrs, "sales_order"), pos: byKey(pos, "material_request_item"),
    bins: byKey(bins?.map((b) => ({ ...b, key: `${b.item_code}|${b.warehouse}` })), "key"),
  };
  const linesOf = byKey(lines, "name");
  const openRows = orders.map((o) => orderRow(o, linesOf[o.name] || [], d));
  const shippedRows = (recent ? shipped || [] : []).map((o) => ({
    title: fac.link("Sales Order", o.name), sub: fac.link("Customer", o.customer), groups: ["shipped"],
    values: { due: frappe.datetime.str_to_user(o.delivery_date), status: { text: __("Shipped"), tone: "ok" } },
  }));

  const grid = fac.rows($("#orders"), {
    lead: { label: __("Order") }, stages: STAGES, rows: openRows, expand: (row) => Promise.resolve(row.children),
    columns: [{ key: "due", label: __("Due") }, { key: "stage", label: __("Stage") },
      { key: "status", label: __("Status") }, { key: "done", label: __("Done"), align: "end" }],
  });
  const count = (key) => openRows.filter((r) => r.groups.includes(key)).length;
  const shippedNote = !recent ? __("not available")
    : recent.length >= CAP ? __("last {0} days, latest {1} delivery lines", [SHIPPED_DAYS, CAP])
    : __("last {0} days", [SHIPPED_DAYS]);
  fac.summary($("#tiles"), [
    { key: "open", label: __("Open"), value: openRows.length, tone: "neutral" },
    { key: "on_track", label: __("On track"), value: count("on_track"), tone: "ok" },
    { key: "at_risk", label: __("At risk"), value: count("at_risk"), note: __("a stage over its norm"), tone: "warn" },
    { key: "late", label: __("Late"), value: count("late"), note: __("past delivery date"), tone: "danger" },
    { key: "ready", label: __("Ready to ship"), value: count("ready"), tone: "info" },
    { key: "shipped", label: __("Shipped"), value: recent ? shippedRows.length : null, note: shippedNote, tone: "neutral" },
  ], { onSelect: (key) => {
    grid.update(key === "shipped" ? shippedRows : openRows);
    grid.setFilter(key === "shipped" ? null : key);
  } });
  $("#rules").textContent = __(
    "Late: past its delivery date. At risk: a stage over its norm (days expected/max). On track: the rest; a stage past its expected days shows Warning. Unknown: a stage you can't read, so the order is not counted on track.",
  );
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
- A `fac.list` inside a loop over orders or lines, or an open-orders read with no `limit`.
- `frappe.db.get_list` for a doctype some viewers cannot read, or `.catch(() => null)` on a read, which hides a real error as "not available".
- Norms typed in without a basis, or not shown to the user in the build plan.
- Counting a warning stage as at risk, or counting a late order again as at risk.
- Counting an order as on track, or Shipped as 0, when a read it depends on was refused.
- A page that stops drawing, or draws 0, when one doctype is refused.
- A document name shown as text instead of through `fac.link`.
