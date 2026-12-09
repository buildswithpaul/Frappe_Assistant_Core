import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { makeBlocks } from "./pageBlocks";
import { makeFrappeStandIn, runPageScript } from "./pageRuntime";

// The worked order tracker in the page-trackers skill: FACO adapts it, so it must count right
// against ERPNext-shaped records.
const SKILL = resolve(import.meta.dirname, "../../../../../docs/skills/page_trackers.md");

function example(tag) {
	let doc = "";
	try {
		doc = readFileSync(SKILL, "utf-8");
	} catch {
		throw new Error("docs/skills/page_trackers.md is missing");
	}
	const match = doc.match(new RegExp("```" + tag + " tracker-example\\n([\\s\\S]*?)\\n```"));
	if (!match) throw new Error(`no \`\`\`${tag} tracker-example block in page_trackers.md`);
	return match[1];
}

// ---- Records, shaped as frappe.client.get_list returns them ----------------------------------
// A row with `_child` is one child-table row joined to its parent, as Frappe's get_list joins a
// child table named in fields or filters.

const so = (name, more) => ({
	name,
	docstatus: 1,
	customer: `CUST-${name}`,
	transaction_date: "2026-11-10",
	delivery_date: "2026-12-10",
	per_delivered: 0,
	status: "To Deliver and Bill",
	...more,
});
const soLine = (order, row, more) => ({
	...order,
	_child: {
		doctype: "Sales Order Item",
		name: row,
		item_code: `ITEM-${row}`,
		warehouse: "Finished Goods",
		qty: 1,
		delivered_qty: 0,
		...more,
	},
});
const wo = (name, order, row, more) => ({
	name,
	docstatus: 1,
	sales_order: order,
	sales_order_item: row,
	status: "In Process",
	qty: 1,
	produced_qty: 0,
	material_transferred_for_manufacturing: 1,
	skip_transfer: 0,
	actual_end_date: null,
	...more,
});
const jc = (name, workOrder, operation, sequence, more) => ({
	name,
	docstatus: 0,
	work_order: workOrder,
	operation,
	sequence_id: sequence,
	status: "Open",
	actual_start_date: null,
	actual_end_date: null,
	...more,
});
const done = (start, end) => ({ docstatus: 1, status: "Completed", actual_start_date: `${start} 09:00:00`, actual_end_date: `${end} 17:00:00` });
const qi = (name, jobCard, more) => ({
	name,
	docstatus: 1,
	reference_type: "Job Card",
	reference_name: jobCard,
	status: "Accepted",
	...more,
});
const dn = (name, order, row, posting, isReturn = 0) => ({
	name,
	docstatus: 1,
	is_return: isReturn,
	posting_date: posting,
	_child: { doctype: "Delivery Note Item", against_sales_order: order, so_detail: row },
});
// One request line: its child name is the request and the item, as a Purchase Order Item names it.
const mr = (name, order, item, status = "Pending", type = "Purchase") => ({
	name,
	docstatus: 1,
	status,
	material_request_type: type,
	_child: { doctype: "Material Request Item", name: `${name}:${item}`, sales_order: order, item_code: item },
});
const bin = (item, warehouse, qty) => ({ name: `BIN-${item}-${warehouse}`, item_code: item, warehouse, actual_qty: qty });
// A Purchase Order line raised for one request line (`MR-NAME:ITEM`).
const po = (name, requestLine, date) => ({
	name,
	docstatus: 1,
	_child: {
		doctype: "Purchase Order Item",
		material_request: requestLine.split(":")[0],
		material_request_item: requestLine,
		schedule_date: date,
	},
});

// Orders beside the brief's four, each pinning one rule that ordinary ERPNext data reaches.
const SCENARIOS = {
	// Lines with no Work Order ship from stock: ready only while their warehouse holds what is
	// left to deliver (qty - delivered_qty).
	stock(t) {
		t["Sales Order"].push(
			soLine(so("SO-STOCK"), "STOCK-1", { item_code: "ITEM-FG", warehouse: "Stores", qty: 4, delivered_qty: 2 }),
			soLine(so("SO-NOSTOCK"), "NOSTOCK-1", { item_code: "ITEM-SHORT", warehouse: "Stores", qty: 3 }),
		);
		t.Bin.push(bin("ITEM-FG", "Stores", 2), bin("ITEM-SHORT", "Stores", 1), bin("ITEM-SHORT", "Other", 10));
	},
	// Produced, and the site never inspected it: quality does not apply, the line is ready.
	noqi(t) {
		const order = so("SO-NOQI", { transaction_date: "2026-11-14", delivery_date: "2026-12-03" });
		t["Sales Order"].push(soLine(order, "NOQI-1"));
		t["Work Order"].push(
			wo("WO-NOQI", order.name, "NOQI-1", { status: "Completed", produced_qty: 1, actual_end_date: "2026-11-24 12:00:00" }),
		);
		t["Job Card"].push(
			jc("JC-NOQI-1", "WO-NOQI", "Cutting", 1, done("2026-11-16", "2026-11-18")),
			jc("JC-NOQI-2", "WO-NOQI", "Welding", 2, done("2026-11-19", "2026-11-22")),
		);
	},
	// Cutting finished on the 18th and Welding never started: 7 days queued against Welding's 3/5.
	queued(t) {
		const order = so("SO-QUEUE", { transaction_date: "2026-11-12" });
		t["Sales Order"].push(soLine(order, "QUEUE-1"));
		t["Work Order"].push(wo("WO-QUEUE", order.name, "QUEUE-1"));
		t["Job Card"].push(
			jc("JC-QUEUE-1", "WO-QUEUE", "Cutting", 1, done("2026-11-14", "2026-11-18")),
			jc("JC-QUEUE-2", "WO-QUEUE", "Welding", 2),
		);
	},
	// One request for two items, ordered for one only; a manufacture request and a request already
	// manufactured, neither waiting on a Purchase Order.
	requests(t) {
		t["Material Request"].push(
			mr("MAT-MR-TWO", "SO-RISK", "RM-PAINT"),
			mr("MAT-MR-TWO", "SO-RISK", "RM-WIRE"),
			mr("MAT-MR-MFG", "SO-RISK", "RM-SUB", "Pending", "Manufacture"),
			mr("MAT-MR-DONE", "SO-RISK", "RM-DONE", "Manufactured"),
		);
		t["Purchase Order"].push(po("PUR-ORD-WIRE", "MAT-MR-TWO:RM-WIRE", "2026-12-02"));
	},
	// Return notes, submitted against delivered lines inside the Shipped window: nothing shipped.
	returns(t) {
		t["Delivery Note"].push(
			dn("DN-RET-OLD", "SO-SHIP-OLD", "SHIPOLD-1", "2026-11-24", 1),
			dn("DN-RET-LATE", "SO-LATE", "LATE-2", "2026-11-24", 1),
		);
	},
	// A backflush Work Order (skip_transfer) never transfers material: it is done once work starts.
	backflush(t) {
		const order = so("SO-BACK");
		t["Sales Order"].push(soLine(order, "BACK-1"));
		t["Work Order"].push(
			wo("WO-BACK", order.name, "BACK-1", { status: "Not Started", skip_transfer: 1, material_transferred_for_manufacturing: 0 }),
		);
		t["Job Card"].push(
			jc("JC-BACK-1", "WO-BACK", "Cutting", 1, { status: "Work In Progress", actual_start_date: "2026-11-24 09:00:00" }),
			jc("JC-BACK-2", "WO-BACK", "Welding", 2),
		);
	},
};

// Today is 2026-11-25. Norms in the example: material 3/6, Cutting 2/4, Welding 3/5, quality 1/2,
// ready 2/4; shipped counts the last 3 days, today included (posting_date after 2026-11-22).
function records({ extraAtRisk = 0, plainOpen = 0, scenarios = [] } = {}) {
	const late = so("SO-LATE", { delivery_date: "2026-11-20", per_delivered: 50 });
	const risk = so("SO-RISK", { transaction_date: "2026-11-12" });
	const warn = so("SO-WARN", { transaction_date: "2026-11-15", delivery_date: "2026-12-05" });
	const ready = so("SO-READY", { transaction_date: "2026-11-14", delivery_date: "2026-12-01" });
	const shipped = (name) => so(name, { per_delivered: 100, status: "To Bill" });
	const t = {
		"Sales Order": [
			soLine(late, "LATE-1", { qty: 5 }),
			soLine(late, "LATE-2", { qty: 5, delivered_qty: 5 }),
			soLine(risk, "RISK-1", { qty: 4 }),
			soLine(warn, "WARN-1", { qty: 3 }),
			soLine(ready, "READY-1", { qty: 2 }),
			soLine(shipped("SO-SHIP-1"), "SHIP1-1", { delivered_qty: 1 }),
			soLine(shipped("SO-SHIP-2"), "SHIP2-1", { delivered_qty: 1 }),
			soLine(shipped("SO-SHIP-OLD"), "SHIPOLD-1", { delivered_qty: 1 }),
			soLine(shipped("SO-SHIP-EDGE"), "SHIPEDGE-1", { delivered_qty: 1 }),
		],
		"Work Order": [
			wo("WO-LATE", "SO-LATE", "LATE-1", { qty: 5, material_transferred_for_manufacturing: 5 }),
			wo("WO-RISK", "SO-RISK", "RISK-1", { qty: 4, status: "Not Started", material_transferred_for_manufacturing: 0 }),
			wo("WO-WARN", "SO-WARN", "WARN-1", { qty: 3, material_transferred_for_manufacturing: 3 }),
			wo("WO-READY", "SO-READY", "READY-1", {
				qty: 2,
				material_transferred_for_manufacturing: 2,
				produced_qty: 2,
				status: "Completed",
				actual_end_date: "2026-11-24 16:00:00",
			}),
		],
		"Job Card": [
			jc("JC-LATE-1", "WO-LATE", "Cutting", 1, done("2026-11-15", "2026-11-18")),
			jc("JC-LATE-2", "WO-LATE", "Welding", 2, { status: "Work In Progress", actual_start_date: "2026-11-23 09:00:00" }),
			jc("JC-RISK-1", "WO-RISK", "Cutting", 1),
			jc("JC-RISK-2", "WO-RISK", "Welding", 2),
			jc("JC-WARN-1", "WO-WARN", "Cutting", 1, done("2026-11-17", "2026-11-19")),
			jc("JC-WARN-2", "WO-WARN", "Welding", 2, done("2026-11-20", "2026-11-23")),
			jc("JC-READY-1", "WO-READY", "Cutting", 1, done("2026-11-16", "2026-11-18")),
			jc("JC-READY-2", "WO-READY", "Welding", 2, done("2026-11-19", "2026-11-22")),
		],
		// A draft inspection marked Accepted has not passed quality yet.
		"Quality Inspection": [qi("QI-READY", "JC-READY-2"), qi("QI-WARN-DRAFT", "JC-WARN-2", { docstatus: 0 })],
		"Delivery Note": [
			dn("DN-LATE", "SO-LATE", "LATE-2", "2026-11-19"),
			dn("DN-SHIP-1", "SO-SHIP-1", "SHIP1-1", "2026-11-23"),
			dn("DN-SHIP-2", "SO-SHIP-2", "SHIP2-1", "2026-11-23"),
			dn("DN-SHIP-OLD", "SO-SHIP-OLD", "SHIPOLD-1", "2026-11-20"),
			// Exactly SHIPPED_DAYS ago: outside the window.
			dn("DN-SHIP-EDGE", "SO-SHIP-EDGE", "SHIPEDGE-1", "2026-11-22"),
		],
		// A request already received no longer blocks anything.
		"Material Request": [mr("MAT-MR-RISK", "SO-RISK", "RM-STEEL"), mr("MAT-MR-OLD", "SO-RISK", "RM-BOLT", "Received")],
		"Purchase Order": [po("PUR-ORD-RISK", "MAT-MR-RISK:RM-STEEL", "2026-11-28")],
		Bin: [],
	};
	for (const name of scenarios) SCENARIOS[name](t);
	// More at-risk orders with the whole document chain, so a read per row would show in the count.
	for (let i = 0; i < extraAtRisk; i++) {
		const order = so(`SO-X${i}`, { transaction_date: "2026-11-12" });
		t["Sales Order"].push(soLine(order, `X${i}-1`));
		t["Work Order"].push(wo(`WO-X${i}`, order.name, `X${i}-1`, { material_transferred_for_manufacturing: 0 }));
		t["Job Card"].push(jc(`JC-X${i}`, `WO-X${i}`, "Cutting", 1));
		t["Delivery Note"].push(dn(`DN-X${i}`, order.name, `X${i}-1`, "2026-11-01"));
		t["Material Request"].push(mr(`MAT-MR-X${i}`, order.name, "RM-STEEL"));
		t["Purchase Order"].push(po(`PUR-ORD-X${i}`, `MAT-MR-X${i}:RM-STEEL`, "2026-11-30"));
	}
	for (let i = 0; i < plainOpen; i++) {
		t["Sales Order"].push(soLine(so(`SO-P${String(i).padStart(3, "0")}`), `P${i}-1`));
	}
	return t;
}

// ---- A Frappe get_list over those records -----------------------------------------------------

const CHILD_FIELD = /^`tab(.+?)`\.(\w+)(?: as (\w+))?$/;

const OPS = {
	"=": (a, b) => a === b,
	"!=": (a, b) => a !== b,
	"<": (a, b) => a < b,
	">": (a, b) => a > b,
	"<=": (a, b) => a <= b,
	">=": (a, b) => a >= b,
	in: (a, b) => b.includes(a),
	"not in": (a, b) => !b.includes(a),
};

// Frappe refuses a column the table lacks; so does this, so a misspelt field fails the test.
function column(row, parent, doctype, field) {
	const source = doctype === parent ? row : row._child?.doctype === doctype ? row._child : null;
	if (!source || !(field in source)) throw Object.assign(new Error(`Unknown column ${doctype}.${field}`), { status: 417 });
	return source[field];
}

function normalFilters(doctype, filters) {
	if (!filters) return [];
	if (Array.isArray(filters)) return filters.map((f) => (f.length === 3 ? [doctype, ...f] : f));
	return Object.entries(filters).map(([field, value]) =>
		Array.isArray(value) ? [doctype, field, value[0], value[1]] : [doctype, field, "=", value],
	);
}

function getList(tables, { doctype, fields, filters, order_by, limit_page_length }) {
	const filterList = normalFilters(doctype, filters);
	const wanted = fields.map((field) => {
		const m = CHILD_FIELD.exec(field);
		return m ? { doctype: m[1], field: m[2], as: m[3] || m[2] } : { doctype, field, as: field };
	});
	const joinsChild = [...wanted, ...filterList.map(([dt]) => ({ doctype: dt }))].some((w) => w.doctype !== doctype);
	let rows = tables[doctype] || [];
	if (!joinsChild) rows = rows.filter((row, i) => rows.findIndex((r) => r.name === row.name) === i);
	for (const [dt, field, op, value] of filterList) {
		if (!OPS[op]) throw new Error(`Unsupported operator ${op}`);
		rows = rows.filter((row) => OPS[op](column(row, doctype, dt, field), value));
	}
	if (order_by) {
		const [field, dir] = order_by.split(/\s+/);
		rows = [...rows].sort((a, b) => (a[field] < b[field] ? -1 : a[field] > b[field] ? 1 : 0) * (dir === "desc" ? -1 : 1));
	}
	if (limit_page_length) rows = rows.slice(0, limit_page_length);
	return rows.map((row) => Object.fromEntries(wanted.map((w) => [w.as, column(row, doctype, w.doctype, w.field)])));
}

let calls;
let pageErrors;

// `refuse` lists doctypes, or says of one read's args whether the server refuses it.
function standIn(tables, { refuse = [] } = {}) {
	calls = [];
	pageErrors = [];
	const refused = typeof refuse === "function" ? refuse : (args) => refuse.includes(args.doctype);
	const api = {
		user: "sales@example.com",
		// A personal page's frame and the chat hand the stand-in's calls to this, with plain args.
		call: async (method, args) => {
			if (method === "frappe_assistant_core.api.fac_page.my_roles") return ["Sales User"];
			if (method !== "frappe.client.get_list") throw new Error(`unexpected call ${method}`);
			calls.push(args);
			// Frappe answers a read the viewer's roles may not make with 403, as the transports report it.
			if (refused(args)) throw Object.assign(new Error("Not permitted"), { status: 403 });
			return getList(tables, args);
		},
	};
	return makeFrappeStandIn(api, { onError: (error, method) => pageErrors.push(`${method}: ${error.message}`) });
}

const flush = async () => {
	for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r));
};

let root;

async function draw(tables, options) {
	const frappe = standIn(tables, options);
	root = document.createElement("div");
	root.innerHTML = example("html");
	document.body.append(root);
	const result = runPageScript(example("js"), root, frappe, makeBlocks(frappe));
	await flush();
	return result;
}

async function expandAll() {
	for (const toggle of root.querySelectorAll(".mk-row-toggle")) toggle.click();
	await flush();
}

const tiles = () =>
	Object.fromEntries(
		[...root.querySelectorAll(".mk-tile")].map((t) => [
			t.querySelector(".mk-tile-label").textContent,
			t.querySelector(".mk-tile-value").textContent,
		]),
	);
const groups = () => [...root.querySelectorAll(".mk-row-group")].filter((g) => !g.hidden);
const group = (name) => groups().find((g) => g.querySelector(".mk-row-title").textContent === name);
const callsPerDoctype = () => calls.reduce((m, c) => ({ ...m, [c.doctype]: (m[c.doctype] || 0) + 1 }), {});

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(new Date(2026, 10, 25, 10, 0, 0));
});

afterEach(() => {
	vi.useRealTimers();
	root?.remove();
});

describe("the page-trackers worked example", () => {
	it("runs with only what the page's frappe offers", async () => {
		expect(await draw(records())).toEqual({ ok: true });
	});

	it("splits the open orders into late, at risk and on track, and counts ready and shipped", async () => {
		await draw(records());
		expect(tiles()).toEqual({
			Open: "4",
			"On track": "2",
			"At risk": "1",
			Late: "1",
			"Ready to ship": "1",
			Shipped: "2",
		});
		expect(groups().map((g) => g.querySelector(".mk-row-title").textContent)).toEqual(
			expect.arrayContaining(["SO-LATE", "SO-RISK", "SO-WARN", "SO-READY"]),
		);
		expect(groups()).toHaveLength(4);
	});

	it("shows the stage over its norm with its days, and a warning stage as on track with a badge", async () => {
		await draw(records());
		const material = group("SO-RISK").querySelector(".mk-row .mk-strip .mk-stage");
		expect(material.className).toContain("mk-stage-late");
		expect(material.textContent).toBe("13d");
		expect(group("SO-WARN").textContent).toContain("Warning");
		expect(group("SO-WARN").querySelector(".mk-stage-warning").textContent).toBe("2d");
		expect(group("SO-LATE").textContent).toContain("1/2 lines");
		expect(group("SO-LATE").textContent).toContain("50%");
	});

	it("filters the rows by tile, and Shipped lists the orders delivered in the window", async () => {
		await draw(records());
		const tile = (label) => [...root.querySelectorAll(".mk-tile")].find((t) => t.textContent.startsWith(label));
		tile("At risk").click();
		expect(groups().map((g) => g.querySelector(".mk-row-title").textContent)).toEqual(["SO-RISK"]);
		tile("Ready to ship").click();
		expect(groups().map((g) => g.querySelector(".mk-row-title").textContent)).toEqual(["SO-READY"]);
		tile("Shipped").click();
		expect(groups().map((g) => g.querySelector(".mk-row-title").textContent).sort()).toEqual(["SO-SHIP-1", "SO-SHIP-2"]);
		tile("Shipped").click();
		expect(groups()).toHaveLength(4);
	});

	it("puts every document name on the page through fac.link", async () => {
		await draw(records());
		await expandAll();
		const t = records();
		const names = new Set([
			...Object.values(t).flatMap((rows) => rows.map((r) => r.name).filter((n) => !n.startsWith("BIN-"))),
			...t["Sales Order"].flatMap((r) => [r.customer, r._child.item_code]),
			...t["Material Request"].map((r) => r._child.item_code),
		]);
		const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
		const unlinked = [];
		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			for (const name of names) {
				if (node.textContent.includes(name) && !node.parentElement.closest("a.mk-link")) unlinked.push(name);
			}
		}
		expect(unlinked).toEqual([]);
		const linked = [...root.querySelectorAll("a.mk-link")].map((a) => a.textContent);
		expect(linked).toEqual(
			expect.arrayContaining(["SO-RISK", "CUST-SO-RISK", "WO-RISK", "MAT-MR-RISK", "PUR-ORD-RISK", "RM-STEEL", "QI-READY", "DN-LATE"]),
		);
	});

	it("names the short item, its Material Request and the Purchase Order with its date", async () => {
		await draw(records());
		await expandAll();
		const lines = group("SO-RISK").querySelector(".mk-row-lines").textContent;
		expect(lines).toMatch(/Material request.*RM-STEEL.*MAT-MR-RISK.*PUR-ORD-RISK/);
		expect(lines).toContain("28");
		expect(root.textContent).not.toContain("MAT-MR-OLD");
	});

	it("reads each doctype in one batch, however many orders there are", async () => {
		await draw(records());
		const counts = callsPerDoctype();
		// Sales Order: the open list, their lines, and the shipped orders; Delivery Note: the open
		// orders' notes and the window's.
		expect(counts).toEqual({
			"Sales Order": 3,
			"Work Order": 1,
			"Job Card": 1,
			"Quality Inspection": 1,
			"Delivery Note": 2,
			"Material Request": 1,
			"Purchase Order": 1,
			Bin: 1,
		});
		expect(calls.every((c) => c.limit_page_length !== 20)).toBe(true);
		const window = calls.find((c) => JSON.stringify(c.filters).includes("posting_date"));
		expect(window.limit_page_length).toBeGreaterThan(0);
		await draw(records({ extraAtRisk: 6 }));
		expect(groups()).toHaveLength(10);
		expect(callsPerDoctype()).toEqual(counts);
		await expandAll();
		expect(callsPerDoctype()).toEqual(counts);
	});

	it("caps the open orders and says so", async () => {
		await draw(records({ plainOpen: 205 }));
		expect(groups()).toHaveLength(200);
		expect(root.textContent).toContain("first 200");
		const openRead = calls.find((c) => c.doctype === "Sales Order");
		expect(openRead.limit_page_length).toBeGreaterThan(0);
		expect(openRead.limit_page_length).toBeLessThanOrEqual(201);
	});

	it("matches each Purchase Order to its request line, and names only open purchase requests", async () => {
		await draw(records({ scenarios: ["requests"] }));
		await expandAll();
		const lines = [...group("SO-RISK").querySelector(".mk-row-lines").children].map((line) => line.textContent);
		const chain = (item) => lines.find((line) => line.includes(`Material request for ${item}`));
		expect(chain("RM-PAINT")).toMatch(/MAT-MR-TWO → no Purchase Order yet/);
		expect(chain("RM-WIRE")).toMatch(/MAT-MR-TWO → PUR-ORD-WIRE/);
		expect(chain("RM-STEEL")).toMatch(/MAT-MR-RISK → PUR-ORD-RISK/);
		expect(root.textContent).not.toContain("MAT-MR-MFG");
		expect(root.textContent).not.toContain("MAT-MR-DONE");
	});

	it("leaves return Delivery Notes out of Shipped and out of the lines", async () => {
		await draw(records({ scenarios: ["returns"] }));
		await expandAll();
		expect(tiles().Shipped).toBe("2");
		expect(root.textContent).not.toContain("DN-RET");
	});

	it("keeps an order Late or At risk with a stage the viewer cannot read, as the page's rules say", async () => {
		await draw(records({ scenarios: ["queued"] }), { refuse: ["Quality Inspection"] });
		expect(group("SO-LATE").textContent).toContain("Late");
		expect(group("SO-QUEUE").textContent).toContain("At risk");
		expect(group("SO-WARN").textContent).toContain("Unknown");
	});

	it("keeps drawing when a doctype is refused, without its links", async () => {
		await draw(records(), { refuse: ["Purchase Order"] });
		expect(groups()).toHaveLength(4);
		expect(pageErrors).toEqual([]);
		await expandAll();
		const lines = group("SO-RISK").querySelector(".mk-row-lines");
		expect(lines.textContent).toContain("MAT-MR-RISK");
		expect(lines.textContent).toContain("not available");
		expect(root.querySelector('a[href^="/app/purchase-order/"]')).toBeNull();
	});

	it("shows a refused Work Order read's stages as not available and still counts the orders", async () => {
		await draw(records(), { refuse: ["Work Order"] });
		expect(groups()).toHaveLength(4);
		expect(tiles().Open).toBe("4");
		expect(root.querySelector('a[href^="/app/work-order/"]')).toBeNull();
		expect(group("SO-RISK").querySelector(".mk-stage").getAttribute("aria-label")).toContain("not available");
	});

	it("makes a line without a Work Order ready only from stock, and counts no days for it", async () => {
		await draw(records({ scenarios: ["stock"] }));
		const ready = (name) => [...group(name).querySelector(".mk-row .mk-strip").children].at(-2);
		expect(ready("SO-STOCK").className).not.toContain("mk-stage-not_started");
		expect(ready("SO-STOCK").textContent).not.toMatch(/\d+d/);
		expect(ready("SO-NOSTOCK").className).toContain("mk-stage-not_started");
		expect(group("SO-NOSTOCK").textContent).toContain("0%");
		expect(group("SO-STOCK").textContent).toContain("100%");
		expect(tiles()["Ready to ship"]).toBe("2");
	});

	it("says a current stage that has not started yet is not started", async () => {
		await draw(records({ scenarios: ["stock"] }));
		const stage = (name) => group(name).querySelector(".mk-row").querySelectorAll(":scope > .mk-row-cell")[1].textContent;
		expect(stage("SO-NOSTOCK")).toContain("Ready to ship");
		expect(stage("SO-NOSTOCK")).toContain("not started");
		expect(stage("SO-STOCK")).not.toContain("not started");
	});

	it("leaves quality out for a line nobody inspects", async () => {
		await draw(records({ scenarios: ["noqi"] }));
		const quality = [...group("SO-NOQI").querySelector(".mk-row .mk-strip").children][3];
		expect(quality.className).toContain("mk-stage-not_applicable");
		expect(group("SO-NOQI").textContent).toContain("On track");
		expect(tiles()).toMatchObject({ "Ready to ship": "2", "At risk": "1" });
	});

	it("counts the days an operation waits after the previous one finished", async () => {
		await draw(records({ scenarios: ["queued"] }));
		const welding = [...group("SO-QUEUE").querySelector(".mk-row .mk-strip").children][2];
		expect(welding.className).toContain("mk-stage-late");
		expect(welding.textContent).toBe("7d");
		expect(group("SO-QUEUE").textContent).toContain("At risk");
	});

	it("treats a backflush Work Order's material as done once work starts", async () => {
		await draw(records({ scenarios: ["backflush"] }));
		const material = group("SO-BACK").querySelector(".mk-row .mk-strip .mk-stage");
		expect(material.className).toContain("mk-stage-done");
		expect(group("SO-BACK").textContent).toContain("On track");
	});

	it("shows Shipped as not available, not 0, when Delivery Notes are refused", async () => {
		await draw(records(), { refuse: ["Delivery Note"] });
		const shipped = [...root.querySelectorAll(".mk-tile")].find((t) => t.textContent.startsWith("Shipped"));
		expect(shipped.querySelector(".mk-tile-value").textContent).toBe("");
		expect(shipped.querySelector(".mk-tile-note").textContent).toContain("not available");
		expect(tiles().Open).toBe("4");
	});

	it("never names Shipped as the stage of an open order whose earlier stages it cannot read", async () => {
		const stageText = (row) => row.querySelectorAll(":scope > .mk-row-cell")[1].textContent;
		for (const [refuse, scenarios] of [[["Work Order"], []], [["Bin"], ["stock"]]]) {
			await draw(records({ scenarios }), { refuse });
			await expandAll();
			const rows = groups().flatMap((g) => [...g.querySelectorAll(".mk-row")].filter((r) => r.querySelector(".mk-row-cell")));
			const unread = rows.filter((r) => /not available/.test(stageText(r)));
			expect(unread.length, refuse.join()).toBeGreaterThan(0);
			for (const row of rows) expect(stageText(row), refuse.join()).not.toMatch(/Shipped/);
			// A delivered line may say Delivered; an open order never does.
			for (const g of groups()) expect(stageText(g.querySelector(".mk-row")), refuse.join()).not.toMatch(/Delivered/);
			root.remove();
		}
	});

	it("says so in one line, never Delivered or 0%, when it cannot read the orders' lines", async () => {
		// Frappe checks read on each joined table (db_query.append_table), so a viewer refused
		// Sales Order Item is refused the lines read while the open-orders read passes.
		await draw(records(), { refuse: (args) => args.fields.some((f) => f.includes("tabSales Order Item")) });
		expect(root.querySelector("#orders").textContent).toBe("You can't read the Sales Orders' lines, so there is nothing to track.");
		expect(groups()).toHaveLength(0);
		expect(root.textContent).not.toMatch(/Delivered|On track|0%/);
		expect(pageErrors).toEqual([]);
	});

	it("reports no page error for any refused read", async () => {
		await draw(records(), { refuse: ["Work Order", "Delivery Note", "Material Request", "Bin"] });
		expect(groups()).toHaveLength(4);
		expect(pageErrors).toEqual([]);
	});

	it("does not count orders whose stages it cannot read as on track", async () => {
		await draw(records(), { refuse: ["Work Order"] });
		expect(tiles()).toMatchObject({ Open: "4", Late: "1", "On track": "0", "Ready to ship": "0" });
		expect(group("SO-WARN").textContent).toContain("Unknown");
		expect(root.querySelector("#rules").textContent).toContain("Unknown");
	});
});
