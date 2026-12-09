import { afterEach, describe, expect, it, vi } from "vitest";

import { deskBlocks, makeBlocks } from "./pageBlocks";
import { makeFrappeStandIn } from "./pageRuntime";
import { fakeFrappe } from "./__tests__/pageBlocksFake";

describe("canWrite", () => {
	it("answers whether the viewer may write the record", async () => {
		const f = fakeFrappe({ answers: { "frappe.client.has_permission": { has_permission: true } } });
		expect(await makeBlocks(f).canWrite("ToDo", "T-1")).toBe(true);
		expect(f.calls[0]).toMatchObject({
			method: "frappe.client.has_permission",
			type: "GET",
			args: { doctype: "ToDo", docname: "T-1", perm_type: "write" },
		});
	});

	it("answers false when the viewer may not", async () => {
		const f = fakeFrappe({ answers: { "frappe.client.has_permission": { has_permission: false } } });
		expect(await makeBlocks(f).canWrite("ToDo", "T-1")).toBe(false);
	});

	it("answers false when the check itself fails", async () => {
		const f = fakeFrappe({ answers: { "frappe.client.has_permission": new Error("offline") } });
		expect(await makeBlocks(f).canWrite("ToDo", "T-1")).toBe(false);
	});
});

describe("updated", () => {
	it("says who changed the record last and when", () => {
		const text = makeBlocks(fakeFrappe()).updated({ modified_by: "avery@example.com", modified: "2026-11-13 10:00:00" });
		expect(text).toBe("Updated by avery@example.com · 13-11-2026");
	});

	it("leaves out what the record does not carry", () => {
		const blocks = makeBlocks(fakeFrappe());
		expect(blocks.updated({ modified_by: "avery@example.com" })).toBe("Updated by avery@example.com");
		expect(blocks.updated({})).toBe("");
	});
});


describe("periodPicker", () => {
	const mountPicker = (options) => {
		const el = document.createElement("div");
		const picker = makeBlocks(fakeFrappe()).periodPicker(el, options);
		return { el, picker, select: el.querySelector("select") };
	};

	it("lists the periods, from plain strings or value and label pairs, with the current one chosen", () => {
		const { el, select } = mountPicker({ options: ["NOV-26 F1", "OCT-26 F2"], value: "OCT-26 F2", label: "Period" });
		expect([...select.options].map((o) => o.value)).toEqual(["NOV-26 F1", "OCT-26 F2"]);
		expect(select.value).toBe("OCT-26 F2");
		expect(el.querySelector(".mk-field.mk-period label").textContent).toBe("Period");
		const pairs = mountPicker({ options: [{ value: "p1", label: "First" }] }).select;
		expect([pairs.options[0].value, pairs.options[0].textContent]).toEqual(["p1", "First"]);
	});

	it("tells the page when the user picks another period", () => {
		const changes = [];
		const { picker, select } = mountPicker({ options: ["A", "B"], value: "A", onChange: (v) => changes.push(v) });
		select.value = "B";
		select.dispatchEvent(new Event("change"));
		expect(changes).toEqual(["B"]);
		expect(picker.value()).toBe("B");
	});

	it("changes the period from the page without reporting it back", () => {
		const changes = [];
		const { picker, select } = mountPicker({ options: ["A", "B"], value: "A", onChange: (v) => changes.push(v) });
		picker.set("B");
		expect(select.value).toBe("B");
		expect(changes).toEqual([]);
	});

	it("sets labels as text, never as html", () => {
		const { el } = mountPicker({ options: [{ value: "x", label: "<b>x</b>" }], label: "<img src=x>" });
		expect(el.querySelector("img")).toBeNull();
		expect(el.querySelector("b")).toBeNull();
	});
});

describe("hasRole", () => {
	const ROLES = "frappe_assistant_core.api.fac_page.my_roles";

	it("answers whether the viewer holds the role, asking the server once", async () => {
		const f = fakeFrappe({ answers: { [ROLES]: ["Sales User"] } });
		const blocks = makeBlocks(f);
		expect(await blocks.hasRole("Sales User")).toBe(true);
		expect(await blocks.hasRole("Stock User")).toBe(false);
		expect(f.calls.filter((c) => c.method === ROLES)).toHaveLength(1);
		expect(f.calls[0].type).toBe("GET");
	});

	it("answers false when the check fails, so Edit stays hidden", async () => {
		const f = fakeFrappe({ answers: { [ROLES]: new Error("offline") } });
		expect(await makeBlocks(f).hasRole("Sales User")).toBe(false);
	});

	it("answers false for no role without asking", async () => {
		const f = fakeFrappe();
		expect(await makeBlocks(f).hasRole("")).toBe(false);
		expect(f.calls).toHaveLength(0);
	});
});

const TRACKER_BLOCKS = ["summary", "legend", "rows", "link", "stageCell", "rollUp"];

describe("the tracker blocks", () => {
	it("makeBlocks offers the tracker blocks", () => {
		const blocks = makeBlocks(fakeFrappe());
		for (const name of TRACKER_BLOCKS) expect(typeof blocks[name], name).toBe("function");
	});

	it("deskBlocks offers them too", () => {
		const blocks = deskBlocks({ datetime: {} }, () => "csrf");
		for (const name of TRACKER_BLOCKS) expect(typeof blocks[name], name).toBe("function");
	});

	it("draws a summary tile through the offered block", () => {
		const el = document.createElement("div");
		makeBlocks(fakeFrappe()).summary(el, [{ key: "late", label: "Late", value: 3, tone: "danger" }]);
		expect(el.querySelector(".mk-tile")).not.toBeNull();
	});
});

describe("fac.list", () => {
	const fail = (status, message = "Not permitted") => Object.assign(new Error(message), { status });

	it("reads every row with frappe.client.get_list over GET unless a limit is given", async () => {
		const call = vi.fn(async () => [{ name: "SO-1" }]);
		const frappe = makeFrappeStandIn({ call, user: "a@example.com" });
		expect(await makeBlocks(frappe).list("Sales Order", { filters: { docstatus: 1 } })).toEqual([{ name: "SO-1" }]);
		expect(call.mock.calls[0][0]).toBe("frappe.client.get_list");
		expect(call.mock.calls[0][1]).toMatchObject({
			doctype: "Sales Order",
			fields: ["name"],
			filters: { docstatus: 1 },
			limit_page_length: 0,
		});
		expect(call.mock.calls[0][2]).toBe("GET");
		await makeBlocks(frappe).list("Sales Order", { fields: ["name", "customer"], order_by: "name asc", limit: 5 });
		expect(call.mock.calls[1][1]).toMatchObject({ fields: ["name", "customer"], order_by: "name asc", limit_page_length: 5 });
	});

	it("reads a child table through the parent it names", async () => {
		const call = vi.fn(async () => []);
		const frappe = makeFrappeStandIn({ call, user: "a@example.com" });
		expect(await makeBlocks(frappe).list("Has Role", { parent_doctype: "User" })).toEqual([]);
		expect(call.mock.calls[0][1]).toMatchObject({ doctype: "Has Role", parent: "User" });
	});

	it("resolves null for a refused read, and reports no page error", async () => {
		// The server answers 403 when the viewer's roles cannot read the doctype.
		const onError = vi.fn();
		const frappe = makeFrappeStandIn({ call: async () => Promise.reject(fail(403)), user: "a@example.com" }, { onError });
		expect(await makeBlocks(frappe).list("Purchase Order")).toBeNull();
		expect(onError).not.toHaveBeenCalled();
	});

	it("rejects any other failure, reported as a page error as frappe.db.get_list's is", async () => {
		// A misspelt field: Frappe answers 417.
		const onError = vi.fn();
		const frappe = makeFrappeStandIn({ call: async () => Promise.reject(fail(417, "Unknown column")), user: "a@example.com" }, { onError });
		await expect(makeBlocks(frappe).list("Sales Order", { fields: ["nope"] })).rejects.toThrow("Unknown column");
		expect(onError).toHaveBeenCalledWith(expect.objectContaining({ status: 417 }), "frappe.client.get_list");
	});

	it("asks a personal page's host to note no error for a refusal", async () => {
		const call = vi.fn(async () => []);
		await makeBlocks(makeFrappeStandIn({ call, user: "a@example.com" })).list("ToDo");
		expect(call.mock.calls[0][3]).toEqual({ quietRefusal: true });
	});
});

describe("fac.list on Desk", () => {
	afterEach(() => delete globalThis.fetch);

	it("resolves null for a 403 through fetch, with no Desk dialog and no other call", async () => {
		// Desk's frappe.db.get_list never settles on a 403 and opens "Not permitted" over the page.
		const deskFrappe = { datetime: {}, call: vi.fn(), msgprint: vi.fn(), db: { get_list: vi.fn() } };
		const sent = [];
		globalThis.fetch = vi.fn(async (url) => {
			sent.push(url);
			return { ok: false, status: 403, statusText: "Forbidden", json: async () => ({ exc_type: "PermissionError" }) };
		});
		expect(await deskBlocks(deskFrappe, () => "csrf").list("Purchase Order", { fields: ["name"] })).toBeNull();
		expect(sent).toHaveLength(1);
		expect(sent[0]).toMatch(/^\/api\/method\/frappe\.client\.get_list\?/);
		expect(sent[0]).toContain("limit_page_length=0");
		expect(deskFrappe.call).not.toHaveBeenCalled();
		expect(deskFrappe.msgprint).not.toHaveBeenCalled();
		expect(deskFrappe.db.get_list).not.toHaveBeenCalled();
	});

	it("rejects a server error on Desk", async () => {
		globalThis.fetch = vi.fn(async () => ({ ok: false, status: 500, statusText: "Server Error", json: async () => ({}) }));
		await expect(deskBlocks({ datetime: {} }, () => "csrf").list("Sales Order")).rejects.toMatchObject({ status: 500 });
	});

	it("returns the rows on Desk", async () => {
		globalThis.fetch = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ message: [{ name: "SO-1" }] }) }));
		expect(await deskBlocks({ datetime: {} }, () => "csrf").list("Sales Order")).toEqual([{ name: "SO-1" }]);
	});
});
