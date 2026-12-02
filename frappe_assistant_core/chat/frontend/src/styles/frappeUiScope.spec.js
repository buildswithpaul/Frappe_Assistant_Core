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
const FUI_CSS = join(__dirname, "frappe-ui.css");
const FAC_CSS = join(__dirname, "tailwind.css");
const SCOPE = `.${FUI_SCOPE}`;
// The scope, alone or under a theme on <html>; high contrast outranks dark, as in quiet-ledger.css.
const SCOPED = new RegExp(`^(\\[data-theme="[\\w-]+"\\](:not\\(\\.high-contrast\\))? )?\\${SCOPE}(?![\\w-])`);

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

describe("frappe-ui stylesheet scope", () => {
	let fui;
	beforeAll(async () => {
		fui = await compile(FUI_CSS);
	});

	it("puts every selector under .fac-fui", () => {
		const selectors = selectorsOf(fui.root);
		expect(selectors.length).toBeGreaterThan(500);
		for (const bare of [":root", "html", "body", "*"]) expect(selectors).not.toContain(bare);
		expect(selectors.filter((s) => !SCOPED.test(s))).toEqual([]);
	});

	it("moves frappe-ui's light and dark variables onto the scope", () => {
		expect(declaredBy(fui.root, SCOPE).has("--ink-gray-8")).toBe(true);
		expect(declaredBy(fui.root, `[data-theme="dark"]:not(.high-contrast) ${SCOPE}`).has("--ink-gray-8")).toBe(true);
		expect(fui.css).toContain(`[data-theme="dark"]:not(.high-contrast) ${SCOPE} [type='checkbox']:checked`);
	});

	it("leaves keyframe steps alone", () => {
		const steps = [];
		fui.root.walkAtRules(/keyframes$/i, (at) => at.each((rule) => steps.push(rule.selector)));
		expect(steps.length).toBeGreaterThan(0);
		expect(steps.filter((s) => s.includes(SCOPE))).toEqual([]);
	});

	it("generates and scopes the lucide icon classes its scanned sources use", () => {
		// Dialog's close button, reached through the frappe-ui folders the config scans.
		expect(fui.css).toContain(`${SCOPE} .lucide-x:where(:not(svg))`);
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

describe("FAC's own stylesheets", () => {
	it("compile on FAC's config, unscoped, even after frappe-ui.css", async () => {
		// Tailwind 3.4 keeps the last @config it saw in the plugin instance; the order Vite
		// compiles stylesheets in is not fixed, so frappe-ui.css runs first here on purpose.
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
	const FUI_STYLESHEET = /(?:^\s*import\s+|@import\s+)["'](?:[^"']*\/frappe-ui(?:-bridge)?\.css|frappe-ui\/[^"']*\.css)["']/m;
	const read = (path) => readFileSync(join(FRONTEND, "src", path), "utf8");

	it("is imported only by the Connections route root, the bridge after it", () => {
		const importers = readdirSync(join(FRONTEND, "src"), { recursive: true })
			.filter((f) => /\.(js|vue|css)$/.test(f) && !f.endsWith(".spec.js"))
			.filter((f) => FUI_STYLESHEET.test(read(f)));
		expect(importers).toEqual([join("views", "ConnectionsView.vue")]);
		const view = read(join("views", "ConnectionsView.vue"));
		expect(view.indexOf("/frappe-ui-bridge.css")).toBeGreaterThan(view.indexOf("/frappe-ui.css"));
	});

	it("reaches the page only through the lazy /connections route", () => {
		const router = read(join("router", "index.js"));
		expect(router).toMatch(/component: \(\) => import\("@\/views\/ConnectionsView\.vue"\)/);
		expect(router).not.toMatch(/^import\s[^;]*ConnectionsView/m);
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
	const run = (from) =>
		postcss([postcssScope({ file: "src/styles/frappe-ui.css", scope: SCOPE, themeExcept: ".high-contrast" })])
			.process(SHEET, { from }).css.replace(/\s+/g, " ").trim();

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

	it("leaves every other file as it was", () => {
		expect(run(FAC_CSS)).toBe(SHEET.replace(/\s+/g, " ").trim());
	});
});
