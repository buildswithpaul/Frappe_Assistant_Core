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

const TOKENS = "../../../styles/quiet-ledger.css";
const THEMES = {
	light: ":root {",
	dark: '[data-theme="dark"] {',
	highContrast: '[data-theme="high-contrast"] {',
};
/** A theme's value for a token, from that theme's block. */
function token(theme, name) {
	const source = readFileSync(resolve(DIR, TOKENS), "utf8");
	const start = source.indexOf(THEMES[theme]);
	const block = source.slice(start, source.indexOf("\n}", start));
	return block.match(new RegExp(`\\n\\s*${name}: ([^;]+);`))?.[1];
}

describe("usage bars", () => {
	it("lays a breakdown list out as one grid, so its tracks are the same length", () => {
		expect(rule("BreakdownBars.vue", ".bar-list")).toContain("display: grid;");
		expect(rule("BreakdownBars.vue", ".bar-row")).toContain("grid-template-columns: subgrid;");
	});

	it("draws an unused track softly, with an outline only in high contrast", () => {
		for (const theme of ["light", "dark"]) {
			expect(token(theme, "--ql-track")).toBe(token(theme, "--ql-border"));
			expect(token(theme, "--ql-track-edge")).toBe("transparent");
		}
		// The high contrast border is black, so a track of that colour would read as a full bar.
		expect(token("highContrast", "--ql-track")).toBe(token("highContrast", "--ql-subtle"));
		expect(token("highContrast", "--ql-track-edge")).toBe("#000000");

		for (const [file, selector] of [
			["ShareBar.vue", ".share-rest"],
			["PlanMeter.vue", ".meter-rest"],
			["AllowanceCard.vue", ".allowance-bar"],
		]) {
			expect(background(rule(file, selector))).toBe("var(--ql-track)");
		}
		// A share bar's track has no left edge: there it continues from the last segment.
		for (const side of ["inset 0 1px", "inset 0 -1px", "inset -1px 0"]) {
			expect(rule("ShareBar.vue", ".share-rest")).toContain(`${side} var(--ql-track-edge)`);
		}
		expect(rule("PlanMeter.vue", ".meter-rest")).toContain("inset 0 0 0 1px var(--ql-track-edge)");
		expect(rule("AllowanceCard.vue", ".allowance-bar")).toContain("inset 0 0 0 1px var(--ql-track-edge)");
	});

	// App.vue repeats data-theme on the app's root, so a dark theme there overrides the tokens that
	// usePreferences' .high-contrast sets on <html>.
	it("keeps a track's outline when high contrast is over the dark theme", () => {
		const both = rule(TOKENS, '.high-contrast [data-theme="dark"]');
		expect(both).toContain("--ql-track-edge: var(--ql-edge);");
	});

	it("fills the chosen switch option solid in high contrast, where a light lift is invisible", () => {
		const chosen = rule("SegmentedToggle.vue", ".high-contrast .segment.active");
		expect(background(chosen)).toBe("var(--ql-accent)");
		expect(chosen).toContain("color: var(--ql-surface);");
	});

	// Muted text on the details' tint falls well under 4.5:1.
	it("writes the small text in the open details in the secondary colour", () => {
		for (const [file, selector] of [
			["BreakdownBars.vue", ".more-toggle"],
			["SpenderDetail.vue", ".detail-muted"],
		]) {
			expect(rule(file, selector)).toContain("color: var(--ql-text-secondary);");
		}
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
		expect(rule("ShareBar.vue", ".share-rest")).toContain("border-radius: 0 3px 3px 0;");
	});

	// A 0 is real: voice usage was once recorded without credits.
	it("closes the whole track when there is nothing to draw on it", () => {
		for (const [value, max] of [[0, 10], [0, 0]]) {
			const bar = mount(ShareBar, { props: { max, segments: [{ key: "a", value, token: "--ql-accent" }] } });
			expect(bar.find(".share-segment").exists()).toBe(false);
			expect(bar.find(".share-rest:first-child").exists()).toBe(true);
		}
		expect(rule("ShareBar.vue", ".share-rest:first-child")).toContain("inset 0 0 0 1px var(--ql-track-edge)");
	});

	it("shades what no record breaks down, and stripes it in high contrast", () => {
		expect(rule(TOKENS, ".ql-unitemised")).not.toContain("gradient");
		const stripes = rule(TOKENS, ".high-contrast .ql-unitemised");
		expect(stripes).toContain("repeating-linear-gradient");
		// Its two colours must differ there, where the muted greys are all close to black.
		expect(stripes).toContain("var(--ql-surface)");
		expect(stripes).toContain("var(--ql-text)");
	});

	// The meter clips its corners, which would cut the unused track's outline off with them.
	it("rounds the meter's unused track with the meter", () => {
		expect(rule("PlanMeter.vue", ".meter-rest")).toContain("border-radius: 0 6px 6px 0;");
		expect(rule("PlanMeter.vue", ".meter-rest:first-child")).toContain("border-radius: 6px;");
	});

	it("does not paint the open details the colour of the track", () => {
		expect(background(rule("SpendTable.vue", ".spend-table .detail-row td"))).toBe("var(--ql-subtle)");
		// High contrast gives both one colour and tells them apart by the track's edge.
		for (const theme of ["light", "dark"]) {
			expect(token(theme, "--ql-subtle")).not.toBe(token(theme, "--ql-track"));
		}
	});

	// Three sections in a two-column grid would leave half of the second line blank.
	it("lets a detail section that wraps fill its line", () => {
		expect(rule("SpenderDetail.vue", ".detail-columns")).toContain("flex-wrap: wrap;");
		expect(rule("SpenderDetail.vue", ".detail-section")).toContain("flex: 1 1 16rem;");
	});

	it("prints the credit cards' figures in the page's own font", () => {
		for (const file of ["ExtraCreditsCard.vue", "AllowanceCard.vue"]) {
			expect(rule(file, ".card-value")).not.toContain("font-family");
		}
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
