// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import postcss from "postcss";
import tailwindcss from "tailwindcss";
import autoprefixer from "autoprefixer";

import postcssConfig from "../../postcss.config.js";
import fuiConfig from "../../tailwind.frappe-ui.config.js";
import { postcssScope } from "../../build/postcssScope.js";
import { FUI_SCOPE } from "../constants/frappeUiScope.js";

// frappe-ui's theme plugin replaces Tailwind's colours, radii and type scale and adds :root
// variables and base rules, so its stylesheet must only ever reach elements inside .fac-fui.
const __dirname = dirname(fileURLToPath(import.meta.url));
const FRONTEND = resolve(__dirname, "../..");
const FUI_BASE_CSS = join(__dirname, "frappe-ui-base.css");
const FUI_CSS = join(__dirname, "frappe-ui.css");
const FAC_CSS = join(__dirname, "tailwind.css");
const SCOPE = `.${FUI_SCOPE}`;
const DARK_SCOPE = `[data-theme="dark"]:not(.high-contrast) ${SCOPE}`;
// Components and utilities: the scope, alone or under a theme on <html>; high contrast outranks
// dark, as in quiet-ledger.css.
const SCOPED = new RegExp(`^(\\[data-theme="[\\w-]+"\\](:not\\(\\.high-contrast\\))? )?\\${SCOPE}(?![\\w-])`);
// The base layer: the same, with everything the scoping adds inside :where().
const WEIGHTLESS = new RegExp(`^(\\[data-theme="[\\w-]+"\\]:not\\(:where\\(\\.high-contrast\\)\\) )?:where\\(\\${SCOPE}\\) `);
// The rules that set frappe-ui's variables on the scope element itself.
const onScope = (selector) => selector === SCOPE || selector.endsWith(` ${SCOPE}`);

// Vite loads postcss.config.js once and runs every stylesheet through the same plugin instances.
const compile = (file, plugins = postcssConfig.plugins) =>
	postcss(plugins).process(readFileSync(file, "utf8"), { from: file });

const inKeyframes = (rule) => rule.parent.type === "atrule" && /keyframes$/i.test(rule.parent.name);

function selectorsOf(root) {
	const selectors = [];
	root.walkRules((rule) => {
		if (!inKeyframes(rule)) selectors.push(...rule.selectors);
	});
	return selectors;
}

function declaredBy(root, selector) {
	const names = new Set();
	root.walkRules((rule) => {
		if (rule.selector === selector) rule.walkDecls((d) => names.add(d.prop));
	});
	return names;
}

// The index just past the bracket or parenthesis that opens `text`, skipping quotes and escapes.
function closing(text) {
	const [open, close] = text[0] === "(" ? ["(", ")"] : ["[", "]"];
	let depth = 0;
	let quote = null;
	for (let i = 0; i < text.length; i++) {
		const c = text[i];
		if (c === "\\") i++;
		else if (quote) quote = c === quote ? null : quote;
		else if (c === '"' || c === "'") quote = c;
		else if (c === open) depth++;
		else if (c === close && --depth === 0) return i + 1;
	}
	throw new Error(`unclosed ${open} in ${text}`);
}

// Splits a selector list at its top-level commas.
function splitList(text) {
	const parts = [];
	let start = 0;
	for (let i = 0; i < text.length; i++) {
		if (text[i] === "\\") i++;
		else if (text[i] === "(" || text[i] === "[") i += closing(text.slice(i)) - 1;
		else if (text[i] === ",") {
			parts.push(text.slice(start, i));
			start = i + 1;
		}
	}
	return [...parts, text.slice(start)];
}

const BY_ARGUMENT = new Set(["not", "is", "has", "matches", "-webkit-any", "-moz-any"]);
const LEGACY_PSEUDO_ELEMENTS = new Set(["before", "after", "first-line", "first-letter"]);
const heavier = (a, b) => ((a[0] - b[0] || a[1] - b[1] || a[2] - b[2]) > 0 ? a : b);

// [ids, classes, types] of one complex selector, for the selectors Tailwind emits: :where() adds
// nothing, :not(), :is() and :has() add their heaviest argument, other pseudo-classes add a class.
function specificity(selector) {
	let total = [0, 0, 0];
	const add = (weight) => (total = total.map((n, i) => n + weight[i]));
	let rest = selector.trim();
	while (rest) {
		const skip = rest.match(/^(?:[\s>+~]+|\*)/);
		const pseudo = rest.match(/^(::?)((?:[\w-]|\\[\s\S])+)/);
		const simple = rest.match(/^([#.]?)(?:[\w-]|\\[\s\S]|[^\x00-\x7f])+/);
		if (skip) {
			rest = rest.slice(skip[0].length);
		} else if (rest[0] === "[") {
			add([0, 1, 0]);
			rest = rest.slice(closing(rest));
		} else if (pseudo) {
			const [, colons, name] = pseudo;
			rest = rest.slice(pseudo[0].length);
			let args = "";
			if (rest[0] === "(") {
				const end = closing(rest);
				args = rest.slice(1, end - 1);
				rest = rest.slice(end);
			}
			if (colons === "::" || LEGACY_PSEUDO_ELEMENTS.has(name)) add([0, 0, 1]);
			else if (BY_ARGUMENT.has(name)) add(splitList(args).map(specificity).reduce(heavier));
			else if (name !== "where") add([0, 1, 0]);
		} else if (simple) {
			add(simple[1] === "#" ? [1, 0, 0] : simple[1] === "." ? [0, 1, 0] : [0, 0, 1]);
			rest = rest.slice(simple[0].length);
		} else {
			throw new Error(`cannot read selector: ${selector}`);
		}
	}
	return total;
}

// Each rule's selectors in order, as postcssScope leaves them: html and body dropped, emptied
// rules gone, keyframe steps skipped.
function rulesOf(root) {
	const rules = [];
	root.walkRules((rule) => {
		const selectors = rule.selectors.filter((s) => !["html", "body"].includes(s.trim()));
		if (!inKeyframes(rule) && selectors.length) rules.push(selectors);
	});
	return rules;
}

// These compile Tailwind, which took over the 5 s default under load: an explicit allowance.
const COMPILES = { timeout: 30_000 };

describe("frappe-ui stylesheet scope", COMPILES, () => {
	let base;
	let fui;
	beforeAll(async () => {
		base = await compile(FUI_BASE_CSS);
		fui = await compile(FUI_CSS);
	}, COMPILES.timeout);

	it("puts every selector under .fac-fui", () => {
		const selectors = [...selectorsOf(base.root), ...selectorsOf(fui.root)];
		expect(selectors.length).toBeGreaterThan(500);
		for (const bare of [":root", "html", "body", "*"]) expect(selectors).not.toContain(bare);
		expect(selectorsOf(base.root).filter((s) => !onScope(s) && !WEIGHTLESS.test(s))).toEqual([]);
		expect(selectorsOf(fui.root).filter((s) => !SCOPED.test(s))).toEqual([]);
	});

	it("measures specificity as browsers do", () => {
		expect(specificity("*")).toEqual([0, 0, 0]);
		expect(specificity(`${SCOPE} *`)).toEqual([0, 1, 0]);
		expect(specificity(`:where(${SCOPE}) p:not(:where(.prose, .ProseMirror) *)`)).toEqual([0, 0, 1]);
		expect(specificity("input:where([type='checkbox']):checked:hover")).toEqual([0, 2, 1]);
		expect(specificity(`${DARK_SCOPE} ::backdrop`)).toEqual([0, 3, 1]);
		expect(specificity("#a .b:is(.c, #d) > e::before")).toEqual([2, 1, 2]);
	});

	it("adds no specificity to frappe-ui's base rules", async () => {
		// Base rules (universal, element, attribute, forms) must lose to FAC's utilities inside the
		// scope as they would on any Tailwind page; only the theme rules on the scope itself differ.
		const unscoped = rulesOf((await compile(FUI_BASE_CSS, [tailwindcss(), autoprefixer()])).root);
		const scoped = rulesOf(base.root);
		expect(scoped.length).toBe(unscoped.length);
		expect(unscoped.flat().length).toBeGreaterThan(30);
		const heavier = scoped.flatMap((selectors, i) =>
			selectors
				.map((now, j) => [unscoped[i][j], now])
				.filter(([was, now]) => !onScope(now) && specificity(now).join() !== specificity(was).join())
				.map(([was, now]) => `${was} -> ${now}`),
		);
		expect(heavier).toEqual([]);
	});

	it("fills a ticked Checkbox with its colour, over the box's own background utility", () => {
		// Checkbox paints its box bg-surface-base and leaves the ticked fill to the forms base rule.
		// Weightless, that rule only ties with the scoped utility, which loads later and wins: a white
		// tick on a white box. The bridge (loaded last) restates the fill at more weight.
		const bridge = postcss.parse(readFileSync(join(__dirname, "frappe-ui-bridge.css"), "utf8"));
		const utility = selectorsOf(fui.root).find((s) => s.endsWith(" .bg-surface-base"));
		expect(utility).toBe(`${SCOPE} .bg-surface-base`);
		const fills = [];
		for (const root of [base.root, bridge]) {
			root.walkDecls("background-color", (decl) => {
				if (decl.value !== "currentColor") return;
				fills.push(...decl.parent.selectors.filter((s) => /\[type=["']checkbox["']\]\)?:checked$/.test(s)));
			});
		}
		expect(fills.length).toBeGreaterThan(0);
		const utilityWeight = specificity(utility);
		const outweighs = (selector) => heavier(specificity(selector), utilityWeight) !== utilityWeight;
		expect(fills.filter(outweighs)).not.toEqual([]);
	});

	it("keeps FAC's focus outline on a focused field, over the forms base's transparent one", () => {
		// The forms base hides a focused field's outline (2px solid transparent on input:focus and
		// its kin), which outranks FAC's own :where() focus-visible outline: inside the scope a
		// keyboard user saw a 1px border change at most. The bridge restates FAC's outline, heavier.
		const bridge = postcss.parse(readFileSync(join(__dirname, "frappe-ui-bridge.css"), "utf8"));
		const compare = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
		const hiding = [];
		base.root.walkDecls("outline", (decl) => {
			if (!decl.value.includes("transparent")) return;
			hiding.push(...decl.parent.selectors.filter((s) => /\b(input|select|textarea)\b.*:focus$/.test(s)));
		});
		expect(hiding.length).toBeGreaterThan(0);
		const restoring = [];
		bridge.walkDecls("outline", (decl) => {
			if (!decl.value.includes("var(--ql-accent)")) return;
			restoring.push(...decl.parent.selectors.filter((s) => s.endsWith(":focus-visible")));
		});
		expect(restoring.length).toBeGreaterThan(0);
		const heaviestHiding = hiding.map(specificity).reduce(heavier);
		for (const selector of restoring) expect(compare(specificity(selector), heaviestHiding)).toBeGreaterThan(0);
		// frappe-ui's own opt-out (a ghost TextInput's focus-visible utility) still has the last word.
		// Found by its declaration: the class name written here would put the utility in FAC's build.
		const optOuts = [];
		fui.root.walkDecls("outline", (decl) => {
			if (!decl.value.includes("transparent")) return;
			optOuts.push(...decl.parent.selectors.filter((s) => s.endsWith(":focus-visible")));
		});
		expect(optOuts.length).toBeGreaterThan(0);
		for (const optOut of optOuts) {
			for (const selector of restoring) expect(compare(specificity(optOut), specificity(selector))).toBeGreaterThan(0);
		}
	});

	it("keeps the scope's class weight on frappe-ui's utilities", () => {
		// So frappe-ui's utilities beat FAC's same-named ones inside the scope. (No FAC utility is
		// named in this file: FAC's Tailwind scans specs too and would generate it for every page.)
		expect(fui.css).toContain(`${SCOPE} .text-ink-gray-8`);
		expect(selectorsOf(fui.root).filter((s) => specificity(s)[1] < 1)).toEqual([]);
	});

	it("moves frappe-ui's light and dark variables onto the scope", () => {
		expect(declaredBy(base.root, SCOPE).has("--ink-gray-8")).toBe(true);
		expect(declaredBy(base.root, DARK_SCOPE).has("--ink-gray-8")).toBe(true);
		expect(base.css).toContain(
			`[data-theme="dark"]:not(:where(.high-contrast)) :where(${SCOPE}) [type='checkbox']:checked`,
		);
	});

	it("sets its variables only on selectors the bridge restates, so the bridge's values win", () => {
		const restated = new Set();
		postcss
			.parse(readFileSync(join(__dirname, "frappe-ui-bridge.css"), "utf8"))
			.walkRules((rule) => rule.selectors.forEach((s) => restated.add(s)));
		const themed = [...selectorsOf(base.root), ...selectorsOf(fui.root)].filter(onScope);
		expect(new Set(themed)).toEqual(new Set([SCOPE, DARK_SCOPE]));
		expect(themed.filter((s) => !restated.has(s))).toEqual([]);
	});

	it("generates and scopes the lucide icon classes its scanned sources use", () => {
		// Dialog's close button, reached through the frappe-ui folders the config scans.
		expect(fui.css).toContain(`${SCOPE} .lucide-x:where(:not(svg))`);
	});

	it("leaves the typography plugin's prose sheet out, even when a scanned file says prose", async () => {
		// Textarea's comments name "prose"; nothing FAC renders through frappe-ui uses the class.
		expect(fui.css).not.toContain(`${SCOPE} .prose`);
		const config = { ...fuiConfig, content: [{ raw: '<div class="prose">x</div>' }] };
		const out = await postcss([tailwindcss(config)]).process("@tailwind components;", { from: undefined });
		expect(out.css).not.toContain(".prose");
	});

	it("generates a lucide class for a scanned Connections file", async () => {
		expect(fuiConfig.content).toContain("./src/components/settings/connections/**/*.{vue,js}");
		// No Connections file draws an icon yet; a raw entry reaches Tailwind's scanner the way a
		// .vue file under the Connections glob does.
		const config = { ...fuiConfig, content: [{ raw: '<span class="lucide-plus" aria-hidden="true" />' }] };
		const out = await postcss([tailwindcss(config)]).process("@tailwind components;", { from: undefined });
		expect(out.css).toContain(".lucide-plus:where(:not(svg))");
		expect(out.css).not.toContain(".lucide-minus");
	});
});

describe("FAC's own stylesheets", COMPILES, () => {
	it("compile on FAC's config, unscoped, even after frappe-ui.css", async () => {
		// Tailwind 3.4 keeps the last @config it saw in the plugin instance; the order Vite
		// compiles stylesheets in is not fixed, so frappe-ui's stylesheets run first on purpose.
		await compile(FUI_BASE_CSS);
		await compile(FUI_CSS);
		const shared = await compile(FAC_CSS);
		const alone = await compile(FAC_CSS, [tailwindcss(), autoprefixer()]);
		expect(shared.css).not.toContain(SCOPE);
		expect(shared.css).not.toContain("--ink-gray-8");
		expect(shared.css).toBe(alone.css);
	});

	it("tailwind.config.js does not bring in frappe-ui", () => {
		expect(readFileSync(join(FRONTEND, "tailwind.config.js"), "utf8")).not.toMatch(/frappe-ui/);
	});

	it("every stylesheet that uses Tailwind names its config", () => {
		const sources = readdirSync(join(FRONTEND, "src"), { recursive: true }).filter((f) => /\.(css|vue)$/.test(f));
		const unnamed = sources.filter((f) => {
			const text = readFileSync(join(FRONTEND, "src", f), "utf8");
			return /@(tailwind|apply)\b/.test(text) && !/^@config\s+["']/m.test(text);
		});
		expect(unnamed).toEqual([]);
	});
});

describe("where frappe-ui's stylesheet loads", () => {
	// Imported anywhere the entry reaches (main.js above all), it would ship on every page.
	const FUI_STYLESHEET = /(?:^\s*import\s+|@import\s+)["'](?:[^"']*\/frappe-ui(?:-base|-bridge)?\.css|frappe-ui\/[^"']*\.css)["']/m;
	const read = (path) => readFileSync(join(FRONTEND, "src", path), "utf8");

	const sources = () =>
		readdirSync(join(FRONTEND, "src"), { recursive: true }).filter((f) => /\.(js|vue|css)$/.test(f) && !f.endsWith(".spec.js"));

	it("is imported only by styles/fui.js: base, then utilities, then the bridge", () => {
		const importers = sources().filter((f) => FUI_STYLESHEET.test(read(f)));
		expect(importers).toEqual([join("styles", "fui.js")]);
		const module = read(join("styles", "fui.js"));
		const order = ["/frappe-ui-base.css", "/frappe-ui.css", "/frappe-ui-bridge.css"].map((name) => module.indexOf(name));
		expect(order).not.toContain(-1);
		expect(order).toEqual([...order].sort((a, b) => a - b));
	});

	it("loads with what renders frappe-ui: Connections, the Flow settings, Workspace's other apps, the Marketplace, the chat view, the page write prompt, the widget panel", () => {
		const FUI_MODULE = /^\s*import\s+["']@\/styles\/fui\.js["']/m;
		const importers = sources().filter((f) => FUI_MODULE.test(read(f)));
		expect(importers.sort()).toEqual(
			[
				join("views", "ChatView.vue"),
				join("views", "ConnectionsView.vue"),
				join("views", "MarketplaceView.vue"),
				join("components", "settings", "FlowSettings.vue"),
				join("components", "settings", "workspace", "OtherAppsSection.vue"),
				join("components", "chat", "pages", "PageWritePrompt.vue"),
				join("widget", "panel", "main.js"),
			].sort()
		);
	});

	it("reaches the page write prompt only through the chat view and the lazy /pages view", () => {
		// PageWritePrompt <- PagePanel <- PageDock (ChatView) and PagesView. The installed page app
		// (pageApp/, its own Vite entry and document) is the one other way in.
		const importersOf = (name) =>
			sources().filter((f) => new RegExp(`^import\\s+\\w+\\s+from\\s+["'][^"']*/${name}\\.vue["']`, "m").test(read(f)));
		expect(importersOf("PageWritePrompt").sort()).toEqual(
			[join("components", "chat", "pages", "PagePanel.vue"), join("pageApp", "PageAppPage.vue")].sort()
		);
		expect(importersOf("PagePanel").sort()).toEqual(
			[join("components", "chat", "pages", "PageDock.vue"), join("views", "PagesView.vue")].sort()
		);
		expect(importersOf("PageDock")).toEqual([join("views", "ChatView.vue")]);
	});

	it("reaches the SPA only through lazy routes", () => {
		const router = read(join("router", "index.js"));
		for (const view of ["ConnectionsView", "ChatView", "PagesView"]) {
			expect(router).toMatch(new RegExp(`component: \\(\\) => import\\("@\\/views\\/${view}\\.vue"\\)`));
			expect(router).not.toMatch(new RegExp(`^import\\s[^;]*${view}`, "m"));
		}
	});
});

describe("postcssScope", () => {
	const SHEET = `
		:root { --a: 1; }
		[data-theme="dark"] { --a: 2; }
		[data-theme='dark'] [type='checkbox']:checked { color: red; }
		html { font-family: x; }
		html, body, button { color: red; }
		*, ::before { --b: 0; }
		@media (min-width: 1px) { .x { color: red; } }
		@supports (display: grid) { .y:hover { color: red; } }
		@keyframes spin { from { opacity: 0; } 50% { opacity: .5; } to { opacity: 1; } }
		@font-face { font-family: x; src: url(x.woff2); }
		@property --c { syntax: "<angle>"; inherits: false; initial-value: 0deg; }
		.fac-fui .already { color: red; }
	`;
	const run = (from, options = { file: "src/styles/frappe-ui.css" }) =>
		postcss([postcssScope({ scope: SCOPE, themeExcept: ".high-contrast", ...options })])
			.process(SHEET, { from })
			.css.replace(/\s+/g, " ")
			.trim();

	it("rewrites only the frappe-ui stylesheet", () => {
		const css = run(FUI_CSS);
		expect(css).toContain(".fac-fui { --a: 1; }");
		expect(css).toContain('[data-theme="dark"]:not(.high-contrast) .fac-fui { --a: 2; }');
		expect(css).toContain(`[data-theme="dark"]:not(.high-contrast) .fac-fui [type='checkbox']:checked { color: red; }`);
		expect(css).not.toMatch(/\b(html|body)\b/);
		expect(css).toContain(".fac-fui button { color: red; }");
		expect(css).toContain(".fac-fui *, .fac-fui ::before { --b: 0; }");
		expect(css).toContain("@media (min-width: 1px) { .fac-fui .x { color: red; } }");
		expect(css).toContain("@supports (display: grid) { .fac-fui .y:hover { color: red; } }");
		expect(css).toContain("@keyframes spin { from { opacity: 0; } 50% { opacity: .5; } to { opacity: 1; } }");
		expect(css).toContain("@font-face { font-family: x; src: url(x.woff2); }");
		expect(css).toContain('@property --c { syntax: "<angle>"; inherits: false; initial-value: 0deg; }');
		expect(css).toContain(".fac-fui .already { color: red; }");
		expect(css).not.toContain(".fac-fui .fac-fui");
	});

	it("scopes a weightless stylesheet inside :where(), but the theme variables on the scope itself", () => {
		const css = run(FUI_BASE_CSS, { file: "src/styles/frappe-ui-base.css", weightless: true });
		expect(css).toContain(".fac-fui { --a: 1; }");
		expect(css).toContain('[data-theme="dark"]:not(.high-contrast) .fac-fui { --a: 2; }');
		expect(css).toContain(
			`[data-theme="dark"]:not(:where(.high-contrast)) :where(.fac-fui) [type='checkbox']:checked { color: red; }`,
		);
		expect(css).not.toMatch(/\b(html|body)\b/);
		expect(css).toContain(":where(.fac-fui) button { color: red; }");
		expect(css).toContain(":where(.fac-fui) *, :where(.fac-fui) ::before { --b: 0; }");
		expect(css).toContain("@media (min-width: 1px) { :where(.fac-fui) .x { color: red; } }");
		expect(css).toContain("@keyframes spin { from { opacity: 0; } 50% { opacity: .5; } to { opacity: 1; } }");
		expect(css).toContain(".fac-fui .already { color: red; }");
	});

	it("leaves every other file as it was", () => {
		expect(run(FAC_CSS)).toBe(SHEET.replace(/\s+/g, " ").trim());
		expect(run(FUI_CSS, { file: "src/styles/frappe-ui-base.css", weightless: true })).toBe(
			SHEET.replace(/\s+/g, " ").trim(),
		);
	});
});
