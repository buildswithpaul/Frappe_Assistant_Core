import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import brokenScript from "./__fixtures__/breakdownsPage.js?raw";
import page from "./__fixtures__/breakdownsPage.html?raw";
import fixedScript from "./__fixtures__/breakdownsPageFixed.js?raw";
import { act } from "./pageActions";
import { makeBlocks } from "./pageBlocks";
import { makeFrappeStandIn, runPageScript } from "./pageRuntime";

let root;

beforeEach(() => {
	root = document.createElement("div");
	document.body.append(root);
});

afterEach(() => root.remove());

function record(el, types) {
	const seen = [];
	for (const type of types) el.addEventListener(type, () => seen.push(type));
	return seen;
}

describe("act", () => {
	it("click fires a click", () => {
		root.innerHTML = '<button id="b">Go</button>';
		const seen = record(root.querySelector("#b"), ["click"]);
		expect(act(root, { action: "click", selector: "#b" })).toEqual({ found: true });
		expect(seen).toEqual(["click"]);
	});

	it("fill sets the value and fires input then change", () => {
		root.innerHTML = '<input id="i">';
		const input = root.querySelector("#i");
		const seen = record(input, ["input", "change"]);
		expect(act(root, { action: "fill", selector: "#i", value: "abc" })).toEqual({ found: true });
		expect(input.value).toBe("abc");
		expect(seen).toEqual(["input", "change"]);
	});

	it("select sets the value and fires change", () => {
		root.innerHTML = '<select id="s"><option value="a">A</option><option value="b">B</option></select>';
		const select = root.querySelector("#s");
		const seen = record(select, ["change"]);
		expect(act(root, { action: "select", selector: "#s", value: "b" })).toEqual({ found: true });
		expect(select.value).toBe("b");
		expect(seen).toEqual(["change"]);
	});

	it("select with no option of that value reports it and changes nothing", () => {
		root.innerHTML = '<select id="s"><option value="a">A</option><option value="b">B</option></select>';
		const select = root.querySelector("#s");
		const seen = record(select, ["change"]);
		const result = act(root, { action: "select", selector: "#s", value: "In Progress" });
		expect(result.found).toBe(true);
		expect(result.error).toMatch(/In Progress/);
		expect(select.value).toBe("a");
		expect(seen).toEqual([]);
	});

	it("text picks the matching element among several", () => {
		root.innerHTML = "<button>Take</button><button> Mark fixed </button>";
		const [take, fixed] = root.querySelectorAll("button");
		const clicks = [record(take, ["click"]), record(fixed, ["click"])];
		expect(act(root, { action: "click", selector: "button", text: "Mark fixed" })).toEqual({ found: true });
		expect(clicks).toEqual([[], ["click"]]);
	});

	it("prefers a visible match over a hidden one that comes first", () => {
		root.innerHTML = '<button style="display:none">Go</button><button>Go</button>';
		const seen = [...root.querySelectorAll("button")].map((b) => record(b, ["click"]));
		expect(act(root, { action: "click", selector: "button", text: "Go" })).toEqual({ found: true });
		expect(seen).toEqual([[], ["click"]]);
	});

	it("reports no match as not found", () => {
		expect(act(root, { action: "click", selector: "#nope" })).toEqual({ found: false });
	});

	it("does not click a hidden element and says so", () => {
		// jsdom has no layout (getClientRects is always empty), so hidden means computed style or attribute.
		root.innerHTML =
			'<div style="display:none"><button id="a">A</button></div><button id="b" hidden>B</button>' +
			'<button id="c" style="visibility:hidden">C</button>';
		const seen = ["#a", "#b", "#c"].map((s) => record(root.querySelector(s), ["click"]));
		for (const selector of ["#a", "#b", "#c"])
			expect(act(root, { action: "click", selector })).toEqual({ found: true, hidden: true });
		expect(seen).toEqual([[], [], []]);
	});

	it("returns the querySelectorAll message for an invalid selector", () => {
		const result = act(root, { action: "click", selector: "##" });
		expect(result.found).toBe(false);
		expect(result.error).toEqual(expect.any(String));
		expect(result.error).not.toBe("");
	});
});

describe("breakdowns page, driven the way a page test drives it", () => {
	let calls;

	const fake = vi.fn(async (method, args) => {
		calls.push({ method, args });
		if (method === "frappe_assistant_core.api.fac_page.my_roles") return ["Maintenance User"];
		if (method === "frappe.client.get_list" && args.doctype === "Workstation") return [{ name: "Line 1" }];
		if (method === "frappe.client.get_list" && args.doctype === "Machine Breakdown")
			return [{ name: "MB-0001", workstation: "Line 1", status: "In Progress", stopped_at: "2026-12-07 09:00:00" }];
		return null;
	});

	// Pending calls settle across several microtask/timer turns, so wait until the count holds still.
	async function flush() {
		let last = -1;
		while (last !== calls.length) {
			last = calls.length;
			await new Promise((resolve) => setTimeout(resolve, 5));
		}
	}

	async function markFixed(script) {
		calls = [];
		root.innerHTML = page;
		const standIn = makeFrappeStandIn({ call: fake, user: "meera@example.invalid" });
		runPageScript(script, root, standIn, makeBlocks(standIn));
		await flush();
		expect(act(root, { action: "click", selector: "button", text: "Mark fixed" })).toEqual({ found: true });
		expect(act(root, { action: "fill", selector: "#fixnotes", value: "Replaced belt" })).toEqual({ found: true });
		const before = { calls: calls.length, text: root.textContent };
		expect(act(root, { action: "click", selector: "#savefix" })).toEqual({ found: true });
		await flush();
		return before;
	}

	it("the film page's Mark fixed does nothing", async () => {
		const before = await markFixed(brokenScript);
		expect(calls).toHaveLength(before.calls);
		expect(root.textContent).toBe(before.text);
	});

	it("the fixed page's Mark fixed would save", async () => {
		const before = await markFixed(fixedScript);
		const added = calls.slice(before.calls);
		// The page reloads its tables after saving, so the only other new calls are those reads.
		const writes = added.filter((c) => c.method !== "frappe.client.get_list");
		expect(writes.map((c) => c.method)).toEqual(["frappe.client.set_value"]);
		expect(writes[0].args.name).toBe("MB-0001");
		expect(writes[0].args.fieldname.status).toBe("Fixed");
	});
});
