import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import postcss from "postcss";

import { FUI_SCOPE } from "../constants/frappeUiScope.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const bridge = postcss.parse(readFileSync(join(__dirname, "frappe-ui-bridge.css"), "utf8"));
const ledger = postcss.parse(readFileSync(join(__dirname, "quiet-ledger.css"), "utf8"));

// The neutral, solid-fill and focus variables read by the compiled CSS of Button, Badge, Switch,
// Checkbox, TextInput, TabButtons, Dropdown, Tooltip and Dialog (and the safelisted prose).
// frappe-ui's blue, green, red, amber and violet families keep frappe-ui's own values.
const BRIDGED_VARIABLES = [
	"--ink-base",
	"--ink-gray-1",
	"--ink-gray-2",
	"--ink-gray-3",
	"--ink-gray-4",
	"--ink-gray-5",
	"--ink-gray-6",
	"--ink-gray-7",
	"--ink-gray-8",
	"--ink-gray-9",
	"--surface-base",
	"--surface-elevation-1",
	"--surface-elevation-2",
	"--surface-elevation-3",
	"--surface-alpha-gray-2",
	"--surface-gray-1",
	"--surface-gray-2",
	"--surface-gray-3",
	"--surface-gray-4",
	"--surface-gray-5",
	"--surface-gray-6",
	"--surface-gray-8",
	"--surface-gray-9",
	"--surface-gray-10",
	"--outline-gray-1",
	"--outline-gray-2",
	"--outline-gray-3",
	"--outline-gray-4",
	"--outline-gray-5",
	"--outline-gray-6",
	"--outline-gray-8",
	"--outline-elevation-2",
	"--focus-outline-default",
];

const SCOPE = `.${FUI_SCOPE}`;
const DARK = `[data-theme="dark"]:not(.high-contrast) ${SCOPE}`;
const HIGH_CONTRAST = [`.high-contrast ${SCOPE}`, `[data-theme="high-contrast"] ${SCOPE}`];

// Selectors in ascending specificity, so a later one overrides an earlier one as in the browser.
const THEMES = {
	light: { ledger: [":root"], bridge: [SCOPE] },
	dark: { ledger: [":root", '[data-theme="dark"]'], bridge: [SCOPE, DARK] },
	"high contrast": { ledger: [":root", ".high-contrast"], bridge: [SCOPE, HIGH_CONTRAST[0]] },
};

const PAIRS = [
	["body text on the surface", "--ink-gray-8", "--surface-base"],
	["secondary text on the surface", "--ink-gray-6", "--surface-base"],
	["dialog text on the dialog", "--ink-gray-7", "--surface-elevation-1"],
	["inactive tab text on the tab track", "--ink-gray-5", "--surface-gray-2"],
	["solid button text on its fill", "--ink-base", "--surface-gray-10"],
	["badge text on the badge", "--ink-gray-6", "--surface-gray-2"],
];

function declarations(root, selectors) {
	const vars = new Map();
	for (const selector of selectors) {
		root.each((node) => {
			if (node.type === "rule" && node.selectors.includes(selector)) {
				node.walkDecls((d) => {
					vars.set(d.prop, d.value);
				});
			}
		});
	}
	return vars;
}

function themeVars(theme) {
	const { ledger: own, bridge: scoped } = THEMES[theme];
	return new Map([...declarations(ledger, own), ...declarations(bridge, scoped)]);
}

function resolve(vars, name) {
	let value = vars.get(name);
	for (let ref; (ref = value?.match(/^var\((--[\w-]+)\)$/)); ) value = vars.get(ref[1]);
	return value;
}

function luminance(hex) {
	const m = hex?.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
	if (!m) throw new Error(`not a hex colour: ${hex}`);
	const digits = m[1].length === 3 ? [...m[1]].map((c) => c + c) : m[1].match(/../g);
	const [r, g, b] = digits.map((h) => {
		const c = parseInt(h, 16) / 255;
		return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
	const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
	return (hi + 0.05) / (lo + 0.05);
}

describe("frappe-ui bridge onto Quiet Ledger", () => {
	it.each([SCOPE, DARK, ...HIGH_CONTRAST])("defines every bridged variable under %s", (selector) => {
		const defined = declarations(bridge, [selector]);
		expect(BRIDGED_VARIABLES.filter((name) => !defined.has(name))).toEqual([]);
	});

	it("points only at Quiet Ledger tokens that exist", () => {
		const tokens = declarations(ledger, [":root"]);
		const referenced = new Set(bridge.toString().match(/--ql-[\w-]+/g));
		expect([...referenced].filter((name) => !tokens.has(name))).toEqual([]);
	});

	it.each(Object.keys(THEMES))("%s: solid fills are the accent", (theme) => {
		const vars = themeVars(theme);
		expect(resolve(vars, "--surface-gray-10")).toBe(resolve(vars, "--ql-accent"));
		// White on the dark-theme teal (#2DAA8F) is under 3:1, so dark ink sits on it instead.
		expect(resolve(vars, "--ink-base").toUpperCase()).toBe(theme === "dark" ? "#0E0D09" : "#FFFFFF");
	});

	for (const theme of Object.keys(THEMES)) {
		it.each(PAIRS)(`${theme}: %s is at least 4.5:1`, (_label, ink, fill) => {
			const vars = themeVars(theme);
			expect(contrast(resolve(vars, ink), resolve(vars, fill))).toBeGreaterThanOrEqual(4.5);
		});

		it(`${theme}: tooltip text on the tooltip is at least 4.5:1, in neutral ink`, () => {
			const vars = new Map([...themeVars(theme), ...declarations(bridge, [`${SCOPE} [data-slot="bubble"]`])]);
			expect(resolve(vars, "--surface-gray-10")).toBe(resolve(vars, "--ql-text"));
			expect(contrast(resolve(vars, "--ink-base"), resolve(vars, "--surface-gray-10"))).toBeGreaterThanOrEqual(4.5);
		});
	}
});
