import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// The SPA and widget builds both stub Button's tooltip (build/buttonTooltipShim.js), so no Button
// anywhere in src may ask for one.
const SRC = resolve(process.cwd(), "src");
// A <Button ...> opening tag that carries `tooltip` or `:tooltip` as an attribute.
const BUTTON_TOOLTIP = /<Button\b(?:[^>"']|"[^"]*"|'[^']*')*?\s:?tooltip(?=[\s=/>])/;

function vueFiles(dir) {
	return readdirSync(dir).flatMap((entry) => {
		const path = join(dir, entry);
		if (statSync(path).isDirectory()) return vueFiles(path);
		return entry.endsWith(".vue") ? [path] : [];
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

	it("keeps tooltip off every Button in src", () => {
		const files = vueFiles(SRC);
		expect(files.length).toBeGreaterThan(300);
		const offenders = files.filter((f) => BUTTON_TOOLTIP.test(readFileSync(f, "utf8")));
		expect(offenders).toEqual([]);
	});
});
