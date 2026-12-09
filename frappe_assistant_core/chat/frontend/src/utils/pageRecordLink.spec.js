import { describe, expect, it, vi } from "vitest";

import { isRecordTarget, makeLink, recordRoute } from "./pageRecordLink";

describe("recordRoute", () => {
	it.each([
		["Sales Order", "SAL-ORD-2026-00459", "/app/sales-order/SAL-ORD-2026-00459"],
		["Work Order", "MFG/WO/1", "/app/work-order/MFG%2FWO%2F1"],
		["Item", "A?b#c", "/app/item/A%3Fb%23c"],
		["Job_Card", 7, "/app/job_card/7"],
		["Quality Inspection Template", "QIT 1", "/app/quality-inspection-template/QIT%201"],
		["Item", "javascript:alert(1)", "/app/item/javascript%3Aalert(1)"],
	])("routes %s %s", (doctype, name, route) => expect(recordRoute(doctype, name)).toBe(route));

	it.each([
		["Sales Order;", "x"],
		["../app", "x"],
		["Item/x", "x"],
		["", "x"],
		["Item", ""],
		["Item", "a\u0000b"],
		["Item", "a\nb"],
		[null, "x"],
		["Item", null],
		["Item", { toString: () => "x" }],
		["Item", "x".repeat(141)],
		["Item", ".."],
		["Item", "."],
	])("refuses %s %s", (doctype, name) => {
		expect(isRecordTarget(doctype, name)).toBe(false);
		expect(recordRoute(doctype, name)).toBeNull();
	});

	it("never leaves /app/<slug>/ for a hostile name", () => {
		for (const name of ["a/../../x", "a?b", "a#b", "..%2f", "a\\b", "//evil.example", "javascript:1"]) {
			const url = new URL(recordRoute("Item", name), "https://site.example");
			expect(url.origin).toBe("https://site.example");
			expect(url.pathname.startsWith("/app/item/")).toBe(true);
			expect(url.pathname.split("/")).toHaveLength(4);
			expect(url.search + url.hash).toBe("");
		}
	});
});

describe("makeLink", () => {
	it("opens in a new tab without an opener, with the label or the name", () => {
		const link = makeLink();
		const a = link("Sales Order", "SAL-ORD-1");
		expect(a.tagName).toBe("A");
		expect(a.className).toBe("mk-link");
		expect(a.getAttribute("href")).toBe("/app/sales-order/SAL-ORD-1");
		expect(a.target).toBe("_blank");
		expect(a.rel).toBe("noopener");
		expect(a.textContent).toBe("SAL-ORD-1");
		expect(link("Sales Order", "SAL-ORD-1", "Order 1").textContent).toBe("Order 1");
	});

	it("with openRecord, a click hands the record over instead of navigating", () => {
		const openRecord = vi.fn();
		const a = makeLink(openRecord)("Sales Order", "SAL-ORD-1");
		const click = new MouseEvent("click", { bubbles: true, cancelable: true });
		a.dispatchEvent(click);
		expect(click.defaultPrevented).toBe(true);
		expect(openRecord).toHaveBeenCalledWith("Sales Order", "SAL-ORD-1");
	});

	it("without openRecord, a click is left to the anchor", () => {
		const a = makeLink()("Sales Order", "SAL-ORD-1");
		const click = new MouseEvent("click", { bubbles: true, cancelable: true });
		a.dispatchEvent(click);
		expect(click.defaultPrevented).toBe(false);
	});

	it("passes the name as a string", () => {
		const openRecord = vi.fn();
		makeLink(openRecord)("Item", 7).click();
		expect(openRecord).toHaveBeenCalledWith("Item", "7");
	});

	it("gives plain text for an unreadable doctype or an invalid name", () => {
		const link = makeLink(vi.fn());
		const unreadable = link(null, "PO-1");
		expect(unreadable.tagName).toBe("SPAN");
		expect(unreadable.textContent).toBe("PO-1");
		const hostile = link("Item;", "x", "Label");
		expect(hostile.tagName).toBe("SPAN");
		expect(hostile.textContent).toBe("Label");
		expect(hostile.getAttribute("href")).toBeNull();
	});
});
