import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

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
		expect(rule("ShareBar.vue", ".share-bar")).toContain(EDGE);
		expect(rule("PlanMeter.vue", ".meter-rest")).toContain(EDGE);
	});

	it("does not paint the phone's detail cell the colour of the track", () => {
		expect(background(rule("SpendTable.vue", ".detail-row td"))).not.toBe(
			background(rule("ShareBar.vue", ".share-bar")),
		);
	});
});
