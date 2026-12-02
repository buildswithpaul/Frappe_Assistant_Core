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
// Checkbox, TextInput, TabButtons, Dropdown, Tooltip and Dialog.
const NEUTRAL_VARIABLES = [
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

// The status hues Badge, Button, Dialog, the input error and red menu items use, and the Quiet
// Ledger token each is drawn from. Blue, violet and orange keep frappe-ui's values: Connections
// does not use them.
const STATUS = { green: "success", amber: "warning", red: "danger" };
const statusVariables = (hue) => [
	...[4, 5, 7, 8].map((step) => `--ink-${hue}-${step}`),
	...[2, 3, 4, 7, 8, 9].map((step) => `--surface-${hue}-${step}`),
	...[1, 3, 5].map((step) => `--outline-${hue}-${step}`),
];
const BRIDGED_VARIABLES = [
	...NEUTRAL_VARIABLES,
	...Object.keys(STATUS).flatMap(statusVariables),
	"--ink-red-9",
	"--focus-outline-green",
	"--focus-outline-red",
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

// Button's red solid text is text-ink-base, and dark:text-ink-red-9 under the dark theme.
const RED_SOLID_TEXT = { light: "--ink-base", dark: "--ink-red-9", "high contrast": "--ink-base" };

// [what, text colour, fill, the element the text sits in when the bridge overrides it there].
// Disabled text (ink-gray-3, ink-gray-4 outside the two overrides, ink-<hue>-4) is exempt.
const PAIRS = [
	["body text on the surface", "--ink-gray-8", "--surface-base"],
	["secondary text on the surface", "--ink-gray-6", "--surface-base"],
	["dialog text on the dialog", "--ink-gray-7", "--surface-elevation-1"],
	["inactive tab text on the tab track", "--ink-gray-5", "--surface-gray-2"],
	["solid button text on its fill", "--ink-base", "--surface-gray-10"],
	["badge text on the badge", "--ink-gray-6", "--surface-gray-2"],
	["text on a hovered button or selected menu row", "--ink-gray-8", "--surface-gray-3"],
	["text on a pressed button or highlighted checked row", "--ink-gray-8", "--surface-gray-4"],
	["placeholder in a subtle input", "--ink-gray-4", "--surface-gray-2", `${SCOPE} input`],
	["placeholder in a hovered subtle input", "--ink-gray-4", "--surface-gray-3", `${SCOPE} input`],
	["placeholder in an outline input", "--ink-gray-4", "--surface-base", `${SCOPE} input`],
	["menu group label on the menu", "--ink-gray-4", "--surface-elevation-2", `${SCOPE} [data-slot="group-label"]`],
	["tooltip text on the tooltip", "--ink-base", "--surface-gray-10", `${SCOPE} [data-slot="bubble"]`],
	...Object.keys(STATUS).flatMap((hue) => [
		[`${hue} badge text on its subtle fill`, `--ink-${hue}-7`, `--surface-${hue}-2`],
		[`${hue} badge text on the surface (outline, ghost)`, `--ink-${hue}-7`, "--surface-base"],
		[`${hue} solid badge text (white) on its fill`, "#FFFFFF", `--surface-${hue}-7`],
		[`${hue} dialog icon on its fill`, `--ink-${hue}-5`, `--surface-${hue}-2`],
	]),
	["red solid button text on its fill", RED_SOLID_TEXT, "--surface-red-7"],
	["red solid button text on its hover fill", RED_SOLID_TEXT, "--surface-red-8"],
	["red solid button text on its pressed fill", RED_SOLID_TEXT, "--surface-red-9"],
	["red button text on its hover fill", "--ink-red-7", "--surface-red-3"],
	["red button text on its pressed fill", "--ink-red-7", "--surface-red-4"],
	["red menu item on the menu", "--ink-red-7", "--surface-elevation-2"],
	["input error text on the surface", "--ink-red-5", "--surface-base"],
	["green button text on its subtle fill", "--ink-green-8", "--surface-green-2"],
	["green button text on its hover fill", "--ink-green-8", "--surface-green-3"],
	["green button text on its pressed fill", "--ink-green-8", "--surface-green-4"],
	["green button text on the surface (outline, ghost)", "--ink-green-8", "--surface-base"],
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

function themeVars(theme, under) {
	const { ledger: own, bridge: scoped } = THEMES[theme];
	return new Map([...declarations(ledger, own), ...declarations(bridge, under ? [...scoped, under] : scoped)]);
}

// A variable's final declared text, following plain var() references.
function resolveText(vars, name) {
	let value = vars.get(name);
	for (let ref; (ref = value?.match(/^var\((--[\w-]+)\)$/)); ) value = vars.get(ref[1]);
	return value;
}

// Splits "a, b" at its top-level comma, leaving commas inside var() or color-mix() alone.
function splitArguments(text) {
	let depth = 0;
	for (let i = 0; i < text.length; i++) {
		if (text[i] === "(") depth++;
		else if (text[i] === ")") depth--;
		else if (text[i] === "," && depth === 0) return [text.slice(0, i), text.slice(i + 1)];
	}
	throw new Error(`expected two colours in: ${text}`);
}

// A colour value as [r, g, b] in 0–255, following var() and color-mix(in srgb, …) as a browser does.
function colour(vars, value) {
	const text = value?.trim();
	const ref = text?.match(/^var\((--[\w-]+)\)$/);
	if (ref) return colour(vars, vars.get(ref[1]));
	const hex = text?.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
	if (hex) {
		const digits = hex[1].length === 3 ? [...hex[1]].map((c) => c + c) : hex[1].match(/../g);
		return digits.map((h) => parseInt(h, 16));
	}
	const mix = text?.match(/^color-mix\(in srgb,(.*)\)$/s);
	if (!mix) throw new Error(`cannot resolve colour: ${value}`);
	const [a, b] = splitArguments(mix[1]).map((part) => part.trim().match(/^(.*?)(?:\s+([\d.]+)%)?$/s));
	const weight = a[2] ? Number(a[2]) / 100 : b[2] ? 1 - Number(b[2]) / 100 : 0.5;
	const [first, second] = [colour(vars, a[1]), colour(vars, b[1])];
	return first.map((channel, i) => channel * weight + second[i] * (1 - weight));
}

function luminance([r, g, b]) {
	const [lr, lg, lb] = [r, g, b].map((v) => {
		const c = v / 255;
		return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
}

function contrast(vars, ink, fill) {
	const [hi, lo] = [colour(vars, ink), colour(vars, fill)].map(luminance).sort((x, y) => y - x);
	return (hi + 0.05) / (lo + 0.05);
}

const asColour = (name) => (name.startsWith("--") ? `var(${name})` : name);

// Whether a bridged value reaches a token, through the bridge's own var() and color-mix() chains.
function drawsOn(vars, value, token) {
	if (value.includes(`var(${token})`)) return true;
	return [...value.matchAll(/var\((--[\w-]+)\)/g)].some(([, name]) => vars.has(name) && drawsOn(vars, vars.get(name), token));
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
		expect(resolveText(vars, "--surface-gray-10")).toBe(resolveText(vars, "--ql-accent"));
		// White on the dark-theme teal (#2DAA8F) is under 3:1, so dark ink sits on it instead.
		expect(resolveText(vars, "--ink-base").toUpperCase()).toBe(theme === "dark" ? "#0E0D09" : "#FFFFFF");
	});

	it.each(Object.entries(STATUS))("%s is drawn from --ql-%s in every theme", (hue, token) => {
		for (const selector of [SCOPE, DARK, ...HIGH_CONTRAST]) {
			const vars = declarations(bridge, [selector]);
			const foreign = statusVariables(hue).filter((name) => !drawsOn(vars, vars.get(name), `--ql-${token}`));
			expect(foreign, selector).toEqual([]);
		}
	});

	it("keeps the tooltip in neutral ink", () => {
		for (const theme of Object.keys(THEMES)) {
			const vars = themeVars(theme, `${SCOPE} [data-slot="bubble"]`);
			expect(resolveText(vars, "--surface-gray-10")).toBe(resolveText(vars, "--ql-text"));
		}
	});

	for (const theme of Object.keys(THEMES)) {
		it.each(PAIRS)(`${theme}: %s is at least 4.5:1`, (_label, ink, fill, under) => {
			const vars = themeVars(theme, under);
			const text = typeof ink === "string" ? ink : ink[theme];
			expect(contrast(vars, asColour(text), asColour(fill))).toBeGreaterThanOrEqual(4.5);
		});
	}
});
