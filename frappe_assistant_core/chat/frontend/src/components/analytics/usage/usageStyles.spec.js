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
		expect(rule("ShareBar.vue", ".share-rest")).toContain(EDGE);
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

	it("does not paint the phone's detail cell the colour of the track", () => {
		expect(background(rule("SpendTable.vue", ".detail-row td"))).not.toBe(
			background(rule("ShareBar.vue", ".share-rest")),
		);
	});
});
