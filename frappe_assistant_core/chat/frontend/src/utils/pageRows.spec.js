import { describe, expect, it, vi } from "vitest";

import { stageCell } from "./pageStages";
import { rows } from "./pageRows";

const STAGES = [
	{ key: "cut", label: "Cutting" },
	{ key: "weld", label: "Welding" },
];
const COLUMNS = [
	{ key: "stage", label: "Stage", align: "start" },
	{ key: "status", label: "Status", align: "end" },
];
const cells = (cut, weld) => ({
	cut: stageCell({ label: "Cutting", status: cut }),
	weld: stageCell({ label: "Welding", status: weld }),
});
const ROWS = () => [
	{
		id: "SO-1",
		title: "SO-1 Acme",
		sub: "Acme Ltd",
		meta: "3 lines",
		cells: cells("done", "active"),
		values: {
			stage: { text: "Welding", sub: "4d" },
			status: { text: "Late", tone: "danger" },
		},
		groups: ["late", "open"],
		search: "SO-1 Acme Ltd",
		expandable: true,
	},
	{
		id: "SO-2",
		title: "SO-2 Beta",
		cells: cells("active", "pending"),
		values: { stage: "Cutting", status: { text: "Odd", tone: "purple" } },
		groups: ["open"],
		search: "SO-2 Beta Corp",
	},
];
const CHILD = {
	id: "SO-1-1",
	title: "Item A",
	cells: cells("done", "done"),
	values: {},
	lines: ["Work order WO-1", ["Delivery ", document.createElement("a")]],
};

const make = (options = {}) => {
	const el = document.createElement("div");
	document.body.append(el);
	const api = rows(el, {
		lead: { label: "Order" },
		columns: COLUMNS,
		stages: STAGES,
		rows: ROWS(),
		...options,
	});
	return { el, api };
};
const visible = (el) => [...el.querySelectorAll(".mk-row-group")].filter((g) => !g.hidden);
const type = (el, value) => {
	const input = el.querySelector(".mk-rows-search");
	input.value = value;
	input.dispatchEvent(new Event("input", { bubbles: true }));
};
const flush = () => new Promise((resolve) => setTimeout(resolve));

describe("rows", () => {
	it("draws a header with the lead label, one header per stage, and the trailing labels", () => {
		const { el } = make();
		const head = el.querySelector(".mk-rows-scroll > * > .mk-row");
		expect(head.textContent).toContain("Order");
		expect(head.querySelector(".mk-strip").children).toHaveLength(2);
		expect([...head.querySelectorAll(".mk-strip > *")].map((n) => n.textContent)).toEqual([
			"Cutting",
			"Welding",
		]);
		expect(head.textContent).toContain("Stage");
		expect(head.textContent).toContain("Status");
	});

	it("gives each stage header the full label as its title, to be cut short by the kit", () => {
		const { el } = make({ stages: [{ key: "qc", label: "Quality inspection before delivery" }] });
		const label = el.querySelector(".mk-rows-scroll > * > .mk-row .mk-strip > *");
		expect(label.classList.contains("mk-strip-label")).toBe(true);
		expect(label.title).toBe("Quality inspection before delivery");
	});

	it("tells the kit how many stages there are, so the block widens with them", () => {
		const stages = Array.from({ length: 10 }, (_, i) => ({ key: `s${i}`, label: `Stage ${i}` }));
		const { el } = make({ stages });
		expect(el.querySelector(".mk-rows-scroll > *").style.getPropertyValue("--mk-stages")).toBe("10");
		const { el: plain } = make({ stages: [] });
		expect(plain.querySelector(".mk-rows-scroll > *").style.getPropertyValue("--mk-stages")).toBe("");
	});

	it("marks the strip cell of every row and of the header, so a phone can give it its own line", () => {
		const { el } = make();
		const rowsDrawn = [...el.querySelectorAll(".mk-rows-scroll .mk-row")];
		expect(rowsDrawn.length).toBe(3);
		for (const row of rowsDrawn) {
			const strips = row.querySelectorAll(":scope > .mk-row-strip");
			expect(strips.length).toBe(1);
			expect(strips[0].querySelector(".mk-stage, .mk-strip-label")).not.toBeNull();
		}
		const { el: plain } = make({ stages: [] });
		expect(plain.querySelector(".mk-row-strip")).toBeNull();
	});

	it("draws a row's title, sub, meta, strip and trailing values; a tone value is a badge", () => {
		const { el } = make();
		const [first, second] = el.querySelectorAll(".mk-row-group");
		const row = first.querySelector(".mk-row");
		expect(row.querySelector(".mk-row-title").textContent).toBe("SO-1 Acme");
		expect(row.textContent).toContain("Acme Ltd");
		expect(row.textContent).toContain("3 lines");
		expect(row.querySelectorAll(".mk-strip .mk-stage")).toHaveLength(2);
		const cellsEls = row.querySelectorAll(".mk-row-cell");
		expect(cellsEls[0].textContent).toContain("Welding");
		expect(cellsEls[0].querySelector(".mk-row-cell-sub").textContent).toBe("4d");
		expect(cellsEls[0].querySelector(".mk-badge")).toBeNull();
		const badge = cellsEls[1].querySelector("span.mk-badge.mk-tone-danger");
		expect(badge.textContent).toBe("Late");
		const odd = second.querySelectorAll(".mk-row-cell")[1].querySelector(".mk-badge");
		expect(odd.classList.contains("mk-tone-neutral")).toBe(true);
		expect(odd.className).not.toContain("purple");
	});

	it("takes a Node title (a link) as is", () => {
		const link = document.createElement("a");
		link.textContent = "SO-9";
		const data = ROWS();
		data[0].title = link;
		const { el } = make({ rows: data });
		expect(el.querySelector(".mk-row-title a")).toBe(link);
	});

	it("sets every string as text, never markup", () => {
		const data = ROWS();
		data[0].title = "<img src=x onerror=alert(1)>";
		data[0].sub = "<b>sub</b>";
		data[0].values = {
			stage: { text: "<i>x</i>", sub: "<u>y</u>", tone: "ok" },
			status: "<s>z</s>",
		};
		const { el } = make({
			rows: data,
			expand: async () => [{ ...CHILD, title: "<em>c</em>", lines: ["<p>l</p>"] }],
		});
		el.querySelector(".mk-row-toggle").click();
		return flush().then(() => {
			expect(el.querySelector("img, b, i, u, s, em, p")).toBeNull();
			expect(el.querySelector(".mk-row-title").textContent).toBe(
				"<img src=x onerror=alert(1)>",
			);
			expect(el.querySelector(".mk-row-lines").textContent).toBe("<p>l</p>");
		});
	});

	it("search filters by row.search, all terms, any case", () => {
		const { el } = make();
		type(el, "beta corp");
		expect(visible(el).map((g) => g.querySelector(".mk-row-title").textContent)).toEqual([
			"SO-2 Beta",
		]);
		type(el, "SO beta acme");
		expect(visible(el)).toHaveLength(0);
		type(el, "");
		expect(visible(el)).toHaveLength(2);
	});

	it("falls back to the title text when a row has no search text", () => {
		const data = ROWS();
		delete data[1].search;
		const { el } = make({ rows: data });
		type(el, "so-2");
		expect(visible(el)).toHaveLength(1);
	});

	it("setFilter shows only rows in that group and combines with search; null clears", () => {
		const { el, api } = make();
		api.setFilter("late");
		expect(visible(el)).toHaveLength(1);
		api.setFilter("open");
		expect(visible(el)).toHaveLength(2);
		type(el, "beta");
		expect(visible(el)).toHaveLength(1);
		api.setFilter("late");
		expect(visible(el)).toHaveLength(0);
		api.setFilter(null);
		expect(visible(el)).toHaveLength(1);
	});

	it("starts with the initial filter", () => {
		const { el } = make({ filter: "late" });
		expect(visible(el)).toHaveLength(1);
	});

	it("search can be turned off", () => {
		const { el } = make({ search: false });
		expect(el.querySelector(".mk-rows-search")).toBeNull();
	});

	it("expand loads children once and draws them with a thin strip and their lines", async () => {
		const expand = vi.fn().mockResolvedValue([CHILD]);
		const { el } = make({ expand });
		const toggle = el.querySelector(".mk-row-toggle");
		expect(el.querySelectorAll(".mk-row-toggle")).toHaveLength(1);
		toggle.click();
		await flush();
		const group = el.querySelector(".mk-row-group");
		const child = group.querySelector(".mk-row.mk-row-child");
		expect(child.querySelector(".mk-strip-thin")).not.toBeNull();
		expect(child.querySelectorAll(".mk-row-lines > *")).toHaveLength(2);
		toggle.click();
		expect(child.hidden).toBe(true);
		toggle.click();
		await flush();
		expect(child.hidden).toBe(false);
		expect(expand).toHaveBeenCalledTimes(1);
		expect(expand.mock.calls[0][0].id).toBe("SO-1");
	});

	it("a failed expand shows the error in that row and retries on the next open", async () => {
		const expand = vi.fn().mockRejectedValueOnce(new Error("403")).mockResolvedValue([CHILD]);
		const { el } = make({ expand });
		const group = el.querySelector(".mk-row-group");
		const toggle = el.querySelector(".mk-row-toggle");
		toggle.click();
		await flush();
		expect(group.querySelector(".mk-rows-error").textContent).toBe(
			"These lines could not be loaded.",
		);
		expect(toggle.getAttribute("aria-expanded")).toBe("false");
		toggle.click();
		await flush();
		expect(expand).toHaveBeenCalledTimes(2);
		expect(group.querySelector(".mk-rows-error")).toBeNull();
		expect(group.querySelector(".mk-row-child")).not.toBeNull();
	});

	it("shows emptyText when nothing matches", () => {
		const { el } = make({ emptyText: "No orders" });
		const empty = el.querySelector(".mk-rows-empty");
		expect(empty.hidden).toBe(true);
		type(el, "zzz");
		expect(empty.hidden).toBe(false);
		expect(empty.textContent).toBe("No orders");
		expect(empty.closest(".mk-rows-scroll")).toBeNull();
	});

	it("shows the default empty text", () => {
		const { el } = make({ rows: [] });
		expect(el.querySelector(".mk-rows-empty").textContent).toBe("Nothing to show.");
		expect(el.querySelector(".mk-rows-empty").hidden).toBe(false);
	});

	it("update keeps search and filter and forgets loaded children", async () => {
		const expand = vi.fn().mockResolvedValue([CHILD]);
		const { el, api } = make({ expand });
		api.setFilter("open");
		type(el, "so-1");
		el.querySelector(".mk-row-toggle").click();
		await flush();
		api.update(ROWS());
		expect(el.querySelector(".mk-rows-search").value).toBe("so-1");
		expect(visible(el)).toHaveLength(1);
		expect(el.querySelector(".mk-row-child")).toBeNull();
		expect(el.querySelector(".mk-row-toggle").getAttribute("aria-expanded")).toBe("false");
		el.querySelector(".mk-row-toggle").click();
		await flush();
		expect(expand).toHaveBeenCalledTimes(2);
		api.setFilter("late");
		api.update(ROWS());
		expect(visible(el)).toHaveLength(1);
	});

	it("ignores an expand that resolves after update", async () => {
		let resolve;
		const expand = vi.fn(() => new Promise((r) => (resolve = r)));
		const { el, api } = make({ expand });
		const old = el.querySelector(".mk-row-group");
		el.querySelector(".mk-row-toggle").click();
		api.update(ROWS());
		resolve([CHILD]);
		await flush();
		expect(old.querySelector(".mk-row-child")).toBeNull();
		expect(el.querySelector(".mk-row-child")).toBeNull();
		expect(el.querySelector(".mk-row-toggle").getAttribute("aria-expanded")).toBe("false");
	});

	it("wraps the grid in .mk-rows-scroll, with search and messages outside it", () => {
		const { el } = make();
		const scroll = el.querySelector(".mk-rows-scroll");
		expect(scroll.children).toHaveLength(1);
		expect(scroll.querySelectorAll(".mk-row-group")).toHaveLength(2);
		expect(scroll.querySelector(".mk-rows-search")).toBeNull();
		expect(el.querySelector(".mk-rows-search").closest(".mk-rows-scroll")).toBeNull();
	});

	it("puts the toggle after the title, so titles line up with rows that have none", () => {
		const { el } = make({ expand: () => Promise.resolve([]) });
		const [expandable, plain] = el.querySelectorAll(".mk-row-group .mk-row-lead");
		expect(expandable.lastElementChild.className).toBe("mk-row-toggle");
		expect(expandable.firstElementChild.textContent).toContain("SO-1 Acme");
		expect(plain.firstElementChild.textContent).toContain("SO-2 Beta");
	});

	it("has no toggle without expandable rows or an expand option", () => {
		const { el } = make();
		expect(el.querySelectorAll(".mk-row-toggle")).toHaveLength(0);
		const data = ROWS();
		const second = make({ rows: data, expand: async () => [] });
		expect(second.el.querySelectorAll(".mk-row-toggle")).toHaveLength(1);
	});

	it("the toggle reports aria-expanded and uses toggleLabel", async () => {
		const data = ROWS();
		data[0].toggleLabel = "Items";
		const { el } = make({ rows: data, expand: async () => [CHILD] });
		const toggle = el.querySelector(".mk-row-toggle");
		expect(toggle.textContent).toBe("Items");
		expect(toggle.getAttribute("aria-expanded")).toBe("false");
		toggle.click();
		expect(toggle.getAttribute("aria-expanded")).toBe("true");
		await flush();
		toggle.click();
		expect(toggle.getAttribute("aria-expanded")).toBe("false");
	});

	it("defaults the toggle label to Lines", () => {
		const { el } = make({ expand: async () => [] });
		expect(el.querySelector(".mk-row-toggle").textContent).toBe("Lines");
	});

	it("sets the columns through variables, never inline on a row, with 0 minimums for print", () => {
		const { el } = make();
		const grid = el.querySelector(".mk-rows-scroll > *");
		expect(grid.style.getPropertyValue("--mk-row-cols")).toContain("minmax(280px, 4fr)");
		const print = grid.style.getPropertyValue("--mk-row-cols-print");
		expect(print).toContain("minmax(0, 4fr)");
		expect(print).not.toMatch(/\d+px/);
		expect(el.querySelector(".mk-row").style.gridTemplateColumns).toBe("");
		expect(el.querySelector(".mk-row-group .mk-row").style.gridTemplateColumns).toBe("");
	});

	it("shows the lines when they arrive after a close and reopen during the load", async () => {
		let resolve;
		const expand = vi.fn(() => new Promise((r) => (resolve = r)));
		const { el } = make({ expand });
		const toggle = el.querySelector(".mk-row-toggle");
		toggle.click();
		toggle.click();
		toggle.click();
		expect(toggle.getAttribute("aria-expanded")).toBe("true");
		resolve([CHILD]);
		await flush();
		expect(expand).toHaveBeenCalledTimes(1);
		expect(el.querySelector(".mk-row-child").hidden).toBe(false);
	});

	it("keeps children hidden when the row was closed while they loaded", async () => {
		let resolve;
		const expand = vi.fn(() => new Promise((r) => (resolve = r)));
		const { el } = make({ expand });
		const toggle = el.querySelector(".mk-row-toggle");
		toggle.click();
		toggle.click();
		resolve([CHILD]);
		await flush();
		expect(toggle.getAttribute("aria-expanded")).toBe("false");
		expect(el.querySelector(".mk-row-child").hidden).toBe(true);
		toggle.click();
		expect(el.querySelector(".mk-row-child").hidden).toBe(false);
	});
});
