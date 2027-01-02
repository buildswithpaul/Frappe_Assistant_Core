import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

// The kit every FAC Page is drawn with; the page tools and FACO's skills rely on these classes.
const KIT = readFileSync(resolve(import.meta.dirname, "../../../../public/css/mockup_kit.css"), "utf-8");

describe("the mockup kit", () => {
	it.each([
		".mk-section",
		".mk-section-head",
		".mk-section-meta",
		".mk-list",
		".mk-text",
		".mk-edit-row",
		".mk-edit-error",
		".mk-sev-high",
		".mk-sev-med",
		".mk-sev-low",
		".mk-status-done",
		".mk-status-pending",
		".mk-period",
		".fac-presenting",
		".fac-present-off",
		".mk-summary",
		".mk-tile",
		".mk-tile-label",
		".mk-tile-value",
		".mk-tile-note",
		".mk-tile.is-selected",
		".mk-tone-neutral",
		".mk-tone-ok",
		".mk-tone-warn",
		".mk-tone-danger",
		".mk-tone-info",
		".mk-stage",
		".mk-stage-done",
		".mk-stage-current",
		".mk-stage-warning",
		".mk-stage-late",
		".mk-stage-not_started",
		".mk-stage-not_applicable",
		".mk-strip",
		".mk-strip-thin",
		".mk-legend",
		".mk-legend-item",
		".mk-legend-swatch",
		".mk-rows",
		".mk-rows-head",
		".mk-rows-search",
		".mk-rows-scroll",
		".mk-row",
		".mk-row-group",
		".mk-row-child",
		".mk-row-lead",
		".mk-row-title",
		".mk-row-sub",
		".mk-row-toggle",
		".mk-row-lines",
		".mk-row-cell",
		".mk-row-cell-sub",
		".mk-rows-empty",
		".mk-rows-error",
		".mk-link",
	])("styles %s", (selector) => {
		expect(KIT).toContain(selector);
	});

	it("draws a stage's detail on hover and on keyboard focus", () => {
		expect(KIT).toMatch(/\.mk-stage\[data-detail\]:hover::after,\s*\.mk-stage\[data-detail\]:focus-visible::after/);
	});

	it("prints without the search box or stage tooltips, keeping stage colours", () => {
		const print = KIT.slice(KIT.indexOf("@media print"));
		expect(print).toMatch(/\.mk-rows-search[^{]*\{[^}]*display:\s*none/);
		expect(print).toMatch(/\.mk-stage[^{]*\{[^}]*print-color-adjust:\s*exact/);
	});

	it("scrolls a wide rows block sideways instead of squashing it", () => {
		expect(KIT).toMatch(/\.mk-rows-scroll\s*\{[^}]*overflow-x:\s*auto/);
	});

	it("lets a legend swatch take its colour from the stage or tone class it carries", () => {
		const swatch = KIT.match(/\n\.mk-legend-swatch\s*\{([^}]*)\}/)[1];
		expect(swatch).not.toMatch(/background/);
	});

	it("keeps hidden rows, groups and the empty message hidden despite their display rules", () => {
		expect(KIT).toMatch(/\.mk-row\[hidden\][^{]*\{[^}]*display:\s*none/);
		expect(KIT).toMatch(/\.mk-row-group\[hidden\][^{]*\{[^}]*display:\s*none/);
		expect(KIT).toMatch(/\.mk-rows-empty\[hidden\][^{]*\{[^}]*display:\s*none/);
	});

	it("takes the row columns from a variable, with a separate zero-minimum one for print", () => {
		expect(KIT).toMatch(/\.mk-row\s*\{[^}]*grid-template-columns:\s*var\(--mk-row-cols,/);
		const print = KIT.slice(KIT.indexOf("@media print"));
		expect(print).toMatch(/\.mk-row\s*\{[^}]*grid-template-columns:\s*var\(--mk-row-cols-print,/);
	});

	it("widens a rows block with its stage count, at least 960px", () => {
		const screen = KIT.slice(0, KIT.indexOf("@media print"));
		expect(screen).toMatch(
			/\.mk-rows-scroll\s*>\s*\*\s*\{[^}]*min-width:\s*max\(960px,\s*calc\(500px \+ var\(--mk-stages, 6\) \* 64px\)\)/,
		);
	});

	it("on a narrow block, puts the lead and the strip on lines of their own and drops the 960px minimum", () => {
		expect(KIT).toMatch(/\n\.mk-rows\s*\{[^}]*container-type:\s*inline-size/);
		const screen = KIT.slice(0, KIT.indexOf("@media print"));
		const narrow = screen.slice(screen.indexOf("@container (max-width: 640px)"));
		expect(screen).toContain("@container (max-width: 640px)");
		expect(narrow).toMatch(/\.mk-rows-scroll\s*>\s*\*\s*\{[^}]*min-width:\s*0/);
		expect(narrow).toMatch(/\.mk-row\s*\{[^}]*grid-template-columns:\s*repeat\(auto-fit,\s*minmax\(60px,\s*1fr\)\)/);
		expect(narrow).toMatch(/\.mk-row-lead,\s*\.mk-row-strip\s*\{[^}]*grid-column:\s*1\s*\/\s*-1/);
	});

	it("on a narrow block, gives the header's lead label its own line so column labels stay over values", () => {
		const narrow = KIT.slice(KIT.indexOf("@container (max-width: 640px)"), KIT.indexOf("@media print"));
		expect(narrow).toMatch(/\.mk-row\s*>\s*\.mk-row-sub:first-child\s*\{[^}]*grid-column:\s*1\s*\/\s*-1/);
	});

	it("lets a row's title shrink, so a long one never pushes the toggle into the next column", () => {
		expect(KIT).toMatch(/\n\.mk-row-lead\s*>\s*div\s*\{[^}]*min-width:\s*0/);
	});

	it("gives a rows block its parent's width, so its container query never collapses it in a flex row or an inline-block", () => {
		// container-type: inline-size drops the content's width; a page script may put the block in a flex row.
		expect(KIT).toMatch(/\n\.mk-rows\s*\{[^}]*width:\s*100%/);
		expect(KIT).toMatch(/\n\.mk-rows\s*\{[^}]*contain-intrinsic-inline-size:\s*960px/);
	});

	it("cuts a long stage header short instead of widening its column", () => {
		const label = KIT.match(/\n\.mk-strip-label\s*\{([^}]*)\}/)[1];
		expect(label).toMatch(/overflow:\s*hidden/);
		expect(label).toMatch(/text-overflow:\s*ellipsis/);
		expect(label).toMatch(/white-space:\s*nowrap/);
	});

	it("indents a child row's lead cell, not the row, so its strip lines up with the parent's", () => {
		expect(KIT).not.toMatch(/\n\.mk-row-child\s*\{[^}]*padding/);
		expect(KIT).toMatch(/\n\.mk-row-child\s*>\s*\.mk-row-lead\s*\{[^}]*padding-left/);
	});

	it("prints a link as plain text", () => {
		const print = KIT.slice(KIT.indexOf("@media print"));
		const link = print.match(/\.mk-link\s*\{([^}]*)\}/)[1];
		expect(link).toMatch(/color:\s*inherit/);
		expect(link).toMatch(/text-decoration:\s*none/);
	});

	it("keeps a toned legend swatch square, without the badge's padding", () => {
		expect(KIT.match(/\n\.mk-legend-swatch\s*\{([^}]*)\}/)[1]).toMatch(/padding:\s*0/);
	});

	it("prints a rows block at the sheet's width, not its 960px screen minimum", () => {
		const print = KIT.slice(KIT.indexOf("@media print"));
		expect(print).toMatch(/\.mk-rows-scroll\s*>\s*\*\s*\{[^}]*min-width:\s*0/);
		expect(print).toMatch(/\.mk-row\s*\{[^}]*grid-template-columns:[^;]*minmax\(0/);
	});
});

// A page follows Desk's theme: data-theme="dark" on the document (a frame) or on the shadow host.
describe("the mockup kit's themes", () => {
	const blocks = (css) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => ({ selector: selector.trim(), body }));
	const tokens = (selector) => blocks(KIT).find((block) => block.selector.endsWith(selector))?.body || "";
	const literal = /#[0-9a-f]{3,8}\b|rgba?\(/i;

	it("keeps every colour in a theme token, so a dark page has no light patches", () => {
		const outside = blocks(KIT).filter((block) => !block.selector.includes(":root") && literal.test(block.body));
		expect(outside.map((block) => block.selector)).toEqual([]);
	});

	it("gives every light token a dark value", () => {
		const names = (body) => [...body.matchAll(/(--mk-[\w-]+):\s*[^;]*(#|rgb)/g)].map(([, name]) => name).sort();
		const light = names(tokens(":root,\n:host"));
		expect(light.length).toBeGreaterThan(10);
		expect(names(tokens(':root[data-theme="dark"],\n\t:host([data-theme="dark"])'))).toEqual(light);
	});

	it("is dark on screen only, so a page still prints light", () => {
		expect(KIT).toMatch(/@media screen\s*\{\s*:root\[data-theme="dark"\],\s*:host\(\[data-theme="dark"\]\)\s*\{/);
	});
});
