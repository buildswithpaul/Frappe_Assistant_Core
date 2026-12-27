import { mount } from "@vue/test-utils";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import ShareBar from "./ShareBar.vue";

// jsdom does no layout and resolves no colour tokens, so these read the style rules themselves.
const DIR = resolve(process.cwd(), "src/components/analytics/usage");

/** The declarations of the first rule for `selector` in a component's styles. */
function rule(file, selector) {
	const source = readFileSync(resolve(DIR, file), "utf8");
	const start = source.indexOf(`\n${selector} {`);
	expect(start, `${selector} in ${file}`).toBeGreaterThan(-1);
	return source.slice(start, source.indexOf("}", start));
}
const background = (declarations) => declarations.match(/\bbackground: ([^;]+);/)[1];

const EDGE = "box-shadow: inset 0 0 0 1px var(--ql-edge);";

describe("usage bars", () => {
	it("lays a breakdown list out as one grid, so its tracks are the same length", () => {
		expect(rule("BreakdownBars.vue", ".bar-list")).toContain("display: grid;");
		expect(rule("BreakdownBars.vue", ".bar-row")).toContain("grid-template-columns: subgrid;");
	});

	it("gives every unused track an edge", () => {
		// A share bar's track has no left edge: there it continues from the last segment.
		for (const side of ["inset 0 1px", "inset 0 -1px", "inset -1px 0"]) {
			expect(rule("ShareBar.vue", ".share-rest")).toContain(`${side} var(--ql-edge)`);
		}
		expect(rule("PlanMeter.vue", ".meter-rest")).toContain(EDGE);
	});

	// An edge on the whole bar would show as ticks in the gaps between its segments.
	it("puts a share bar's edge on the unused part only, when there is one", () => {
		const bar = (...values) =>
			mount(ShareBar, {
				props: { max: 10, segments: values.map((value, key) => ({ key, value, token: "--ql-accent" })) },
			});
		expect(bar(4, 3).find(".share-rest").exists()).toBe(true);
		expect(bar(6, 4).find(".share-rest").exists()).toBe(false);
		expect(rule("ShareBar.vue", ".share-bar")).not.toContain("box-shadow");
	});

	// Set apart from its track, a segment under a pixel wide reads as a stray tick.
	it("joins a share bar's unused part to its last segment", () => {
		expect(rule("ShareBar.vue", ".share-rest")).toContain("margin-left: -2px;");
		expect(rule("ShareBar.vue", ".share-rest")).toContain("border-radius: 0 4px 4px 0;");
	});

	// A 0 is real: voice usage was once recorded without credits.
	it("closes the whole track when there is nothing to draw on it", () => {
		for (const [value, max] of [[0, 10], [0, 0]]) {
			const bar = mount(ShareBar, { props: { max, segments: [{ key: "a", value, token: "--ql-accent" }] } });
			expect(bar.find(".share-segment").exists()).toBe(false);
			expect(bar.find(".share-rest:first-child").exists()).toBe(true);
		}
		expect(rule("ShareBar.vue", ".share-rest:first-child")).toContain(EDGE);
	});

	it("does not paint the phone's detail cell the colour of the track", () => {
		expect(background(rule("SpendTable.vue", ".detail-row td"))).not.toBe(
			background(rule("ShareBar.vue", ".share-rest")),
		);
	});
});

describe("conversation drill-down header", () => {
	const drillDown = "../ConversationDrillDown.vue";

	it("wraps between its figures, never inside the total or the date", () => {
		expect(rule(drillDown, ".drilldown-stats")).toContain("flex-wrap: wrap;");
		expect(rule(drillDown, ".stat")).toContain("white-space: nowrap;");
	});

	// Stacked figures wrap, and a separator would be left hanging at a line's end or start.
	it("separates a phone's figures by space alone", () => {
		const source = readFileSync(resolve(DIR, drillDown), "utf8");
		expect(source).toMatch(/@media \(max-width: 520px\) \{[^@]*\.stat-sep \{\s*display: none;/);
	});

	// Beside Back a phone is narrower than the total, which would then run off the page.
	it("gives the figures the full width of a phone", () => {
		const source = readFileSync(resolve(DIR, drillDown), "utf8");
		expect(source).toMatch(/@media \(max-width: 520px\) \{[^@]*\.drilldown-meta \{\s*flex-basis: 100%;/);
	});
});
