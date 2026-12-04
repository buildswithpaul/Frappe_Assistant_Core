import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// The SPA and widget builds both stub Button's tooltip (build/buttonTooltipShim.js), so no Button
// anywhere in src may ask for one. A Button given a tooltip would throw at render in production while
// vitest, which keeps the real tooltip, stays green: so besides the template attribute this also
// catches a `v-bind` object and a render call (`h(Button, { tooltip })`) in .vue and .js files.
const SRC = resolve(process.cwd(), "src");
// A <Button ...> opening tag that carries `tooltip` or `:tooltip` as an attribute.
const BUTTON_TOOLTIP = /<Button\b(?:[^>"']|"[^"]*"|'[^']*')*?\s:?tooltip(?=[\s=/>])/;
const BUTTON_BIND_TOOLTIP = /<Button\b(?:[^>"']|"[^"]*"|'[^']*')*?\sv-bind="[^"]*\btooltip\b/;
const BUTTON_RENDER_TOOLTIP = /\bh\(\s*Button\s*,\s*\{[^}]*\btooltip\b/;
const asksForTooltip = (source) =>
	[BUTTON_TOOLTIP, BUTTON_BIND_TOOLTIP, BUTTON_RENDER_TOOLTIP].some((pattern) => pattern.test(source));

function sourceFiles(dir) {
	return readdirSync(dir).flatMap((entry) => {
		const path = join(dir, entry);
		if (statSync(path).isDirectory()) return sourceFiles(path);
		return /\.(vue|js)$/.test(entry) && !entry.endsWith(".spec.js") ? [path] : [];
	});
}

describe("no tooltip on a frappe-ui Button", () => {
	it("catches a static, bound or multi-line tooltip attribute, not other props", () => {
		expect(BUTTON_TOOLTIP.test('<Button tooltip="Hi">x</Button>')).toBe(true);
		expect(BUTTON_TOOLTIP.test('<Button variant="ghost" :tooltip="t">')).toBe(true);
		expect(BUTTON_TOOLTIP.test('<Button\n\tclass="a"\n\ttooltip\n>')).toBe(true);
		expect(BUTTON_TOOLTIP.test('<Button variant="ghost" data-tooltip-x="1">')).toBe(false);
		expect(BUTTON_TOOLTIP.test('<Button class="tooltip-like" @click="f">')).toBe(false);
	});

	it("catches a v-bind object and a render call, not unrelated ones", () => {
		expect(asksForTooltip('<Button v-bind="{ tooltip: t }">x</Button>')).toBe(true);
		expect(asksForTooltip('h(Button, { variant: "ghost", tooltip: "Hi" })')).toBe(true);
		expect(asksForTooltip('<Button v-bind="{ variant: v }">x</Button>')).toBe(false);
		expect(asksForTooltip('h(Button, { variant: "ghost" }, () => "tooltip")')).toBe(false);
		expect(asksForTooltip('h(Badge, { tooltip: "Hi" })')).toBe(false);
	});

	it("keeps tooltip off every Button in src", () => {
		const files = sourceFiles(SRC);
		expect(files.length).toBeGreaterThan(300);
		const offenders = files.filter((f) => asksForTooltip(readFileSync(f, "utf8")));
		expect(offenders).toEqual([]);
	});
});
