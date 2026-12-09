import { describe, expect, it, vi } from "vitest";

import { legend, summary } from "./pageSummary";

const TILES = [
	{ key: "open", label: "Open", value: 12, note: "orders", tone: "info" },
	{ key: "late", label: "Late", value: "3", tone: "danger" },
];

const host = () => document.createElement("div");

describe("summary", () => {
	it("draws a tile per entry with label, value, note and tone class", () => {
		const el = host();
		summary(el, TILES);
		const tiles = el.querySelectorAll(".mk-summary .mk-tile");
		expect(tiles).toHaveLength(2);
		expect(tiles[0].querySelector(".mk-tile-label").textContent).toBe("Open");
		expect(tiles[0].querySelector(".mk-tile-value").textContent).toBe("12");
		expect(tiles[0].querySelector(".mk-tile-note").textContent).toBe("orders");
		expect(tiles[0].classList.contains("mk-tone-info")).toBe(true);
		expect(tiles[1].querySelector(".mk-tile-note")).toBeNull();
		expect(tiles[1].classList.contains("mk-tone-danger")).toBe(true);
	});

	it("an unknown tone is drawn neutral", () => {
		const el = host();
		summary(el, [{ key: "a", label: "A", value: 1, tone: "purple" }, { key: "b", label: "B", value: 2 }]);
		for (const tile of el.querySelectorAll(".mk-tile")) {
			expect(tile.classList.contains("mk-tone-neutral")).toBe(true);
			expect(tile.className).not.toContain("purple");
		}
	});

	it("tiles are buttons only when onSelect is given", () => {
		const plain = host();
		summary(plain, TILES);
		expect(plain.querySelectorAll("button.mk-tile")).toHaveLength(0);
		expect(plain.querySelectorAll("div.mk-tile")).toHaveLength(2);

		const live = host();
		summary(live, TILES, { onSelect: () => {} });
		const buttons = live.querySelectorAll("button.mk-tile");
		expect(buttons).toHaveLength(2);
		expect(buttons[0].getAttribute("aria-pressed")).toBe("false");
		expect(buttons[0].getAttribute("type")).toBe("button");
	});

	it("selecting a tile marks it and calls onSelect(key); selecting it again clears and calls onSelect(null)", () => {
		const el = host();
		const onSelect = vi.fn();
		summary(el, TILES, { onSelect });
		const [first, second] = el.querySelectorAll("button.mk-tile");
		first.click();
		expect(onSelect).toHaveBeenLastCalledWith("open");
		expect(first.classList.contains("is-selected")).toBe(true);
		expect(first.getAttribute("aria-pressed")).toBe("true");
		second.click();
		expect(onSelect).toHaveBeenLastCalledWith("late");
		expect(first.classList.contains("is-selected")).toBe(false);
		expect(first.getAttribute("aria-pressed")).toBe("false");
		expect(second.classList.contains("is-selected")).toBe(true);
		second.click();
		expect(onSelect).toHaveBeenLastCalledWith(null);
		expect(second.classList.contains("is-selected")).toBe(false);
		expect(second.getAttribute("aria-pressed")).toBe("false");
		expect(onSelect).toHaveBeenCalledTimes(3);
	});

	it("select() marks without calling back", () => {
		const el = host();
		const onSelect = vi.fn();
		const block = summary(el, TILES, { onSelect });
		block.select("late");
		const [first, second] = el.querySelectorAll("button.mk-tile");
		expect(second.classList.contains("is-selected")).toBe(true);
		expect(second.getAttribute("aria-pressed")).toBe("true");
		block.select("open");
		expect(first.classList.contains("is-selected")).toBe(true);
		expect(second.classList.contains("is-selected")).toBe(false);
		block.select(null);
		expect(el.querySelector(".is-selected")).toBeNull();
		expect(onSelect).not.toHaveBeenCalled();
	});

	it("update() redraws, keeping the selection when the key still exists", () => {
		const el = host();
		const onSelect = vi.fn();
		const block = summary(el, TILES, { onSelect });
		block.select("late");
		block.update([{ key: "late", label: "Late", value: 9 }, { key: "new", label: "New", value: 1 }]);
		const tiles = el.querySelectorAll(".mk-tile");
		expect(tiles).toHaveLength(2);
		expect(el.querySelectorAll(".mk-summary")).toHaveLength(1);
		expect(tiles[0].querySelector(".mk-tile-value").textContent).toBe("9");
		expect(tiles[0].classList.contains("is-selected")).toBe(true);
		block.update([{ key: "new", label: "New", value: 1 }]);
		expect(el.querySelector(".is-selected")).toBeNull();
		el.querySelector("button.mk-tile").click();
		expect(onSelect).toHaveBeenLastCalledWith("new");
	});

	it("a value is set as text, never as markup", () => {
		const el = host();
		summary(el, [{ key: "x", label: "<b>L</b>", value: "<img src=x onerror=alert(1)>", note: "<i>n</i>" }]);
		expect(el.querySelector("img")).toBeNull();
		expect(el.querySelector("b")).toBeNull();
		expect(el.querySelector("i")).toBeNull();
		expect(el.querySelector(".mk-tile-value").textContent).toBe("<img src=x onerror=alert(1)>");
	});
});

describe("legend", () => {
	it("draws a swatch per item with the state or tone class and the label", () => {
		const el = host();
		const node = legend(el, [
			{ state: "late", label: "Late" },
			{ tone: "ok", label: "On track" },
			{ state: "nope", tone: "nope", label: "Other" },
		]);
		expect(node).toBe(el.querySelector(".mk-legend"));
		const items = node.querySelectorAll(".mk-legend-item");
		expect(items).toHaveLength(3);
		const swatch = (i) => items[i].querySelector(".mk-legend-swatch");
		expect(swatch(0).classList.contains("mk-stage")).toBe(true);
		expect(swatch(0).classList.contains("mk-stage-late")).toBe(true);
		expect(swatch(1).classList.contains("mk-badge")).toBe(true);
		expect(swatch(1).classList.contains("mk-tone-ok")).toBe(true);
		expect(swatch(2).className).toBe("mk-legend-swatch");
		expect(items[0].textContent).toBe("Late");
		expect(items[2].textContent).toBe("Other");
	});

	it("sets the label as text", () => {
		const el = host();
		legend(el, [{ state: "done", label: "<img src=x>" }]);
		expect(el.querySelector("img")).toBeNull();
	});
});
