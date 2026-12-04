import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import postcss from "postcss";
import { postcssShadowHost } from "../../../build/postcssShadowHost.js";
import { findTeleportToBody, findTailwindUtilities, widgetGuards } from "../../../build/widgetGuards.js";
import widgetConfig from "../../../vite.widget.config.js";
import spaConfig from "../../../vite.config.js";

const run = async (css) => (await postcss([postcssShadowHost()]).process(css, { from: undefined })).css;

describe("postcssShadowHost", () => {
	it("moves page tokens onto the host", async () => {
		expect(await run(":root{--ql-bg:#fff}")).toBe(":host{--ql-bg:#fff}");
	});

	it("retargets theme selectors quoted and unquoted — Vite strips the quotes", async () => {
		expect(await run('[data-theme="dark"]{--a:1}')).toBe(':host([data-theme="dark"]){--a:1}');
		expect(await run("[data-theme=dark] .x{--a:1}")).toBe(':host([data-theme="dark"]) .x{--a:1}');
		expect(await run('html[data-theme="dark"] .faco-widget{c:1}')).toBe(':host([data-theme="dark"]) .faco-widget{c:1}');
	});

	it("drops rules aimed at the page itself", async () => {
		expect(await run("html, body, #app{height:100%} .keep{c:1}")).toBe(".keep{c:1}");
		expect(await run("body{margin:0}")).toBe("");
	});

	it("keeps the real selectors of a list that mixes page and component selectors", async () => {
		expect(await run("html, body, .x{c:1}")).toBe(".x{c:1}");
	});

	it("leaves component selectors alone", async () => {
		expect(await run(".text-block[data-v-1] p{m:0}")).toBe(".text-block[data-v-1] p{m:0}");
	});

	it("keeps a theme's guard inside :host(), where the host can still match it", async () => {
		// :host(X):not(Y) never matches inside a shadow root; the whole compound goes in :host().
		expect(await run('[data-theme="dark"]:not(.high-contrast) .fac-fui{--x:1}')).toBe(
			':host([data-theme="dark"]:not(.high-contrast)) .fac-fui{--x:1}'
		);
		expect(await run('[data-theme="dark"]:not(:where(.high-contrast)) :where(.fac-fui) a{c:1}')).toBe(
			':host([data-theme="dark"]:not(:where(.high-contrast))) :where(.fac-fui) a{c:1}'
		);
	});
});

// These compile Tailwind, which took over the 5 s default under load: an explicit allowance.
describe("frappe-ui styles in the widget build", { timeout: 30_000 }, () => {
	const FRONTEND = resolve(process.cwd());
	const compile = async (file) => {
		const path = resolve(FRONTEND, "src/styles", file);
		return postcss(widgetConfig.css.postcss.plugins).process(readFileSync(path, "utf8"), { from: path });
	};
	const selectorsOf = (root) => {
		const selectors = [];
		root.walkRules((rule) => {
			if (!/keyframes$/i.test(rule.parent.name || "")) selectors.push(...rule.selectors);
		});
		return selectors;
	};

	it("scopes frappe-ui's rules to .fac-fui, then moves its theme onto the host", async () => {
		const all = [];
		for (const file of ["frappe-ui-base.css", "frappe-ui.css"]) {
			const selectors = selectorsOf((await compile(file)).root);
			expect(selectors.length).toBeGreaterThan(10);
			all.push(...selectors);
		}
		// Scoped after retargeting, `.fac-fui :host` would match nothing.
		const strays = all.filter(
			(s) =>
				!/^(:host\(\[data-theme="[\w-]+"\][^)]*\)+ )?(:where\()?\.fac-fui(?![\w-])/.test(s) ||
				/:root\b/.test(s) ||
				/\.fac-fui\)? :host/.test(s)
		);
		expect(strays).toEqual([]);
		expect(all).toContain(':host([data-theme="dark"]:not(.high-contrast)) .fac-fui');
		// Tailwind's dark: variants key on the host's theme too.
		expect(all.some((s) => s.endsWith(':where(:host([data-theme="dark"]), :host([data-theme="dark"]) *)'))).toBe(true);
	});

	it("lowers CSS for the SPA's browsers, so frappe-ui's colours get the SPA's fallbacks only", () => {
		// The SPA's cssTarget is Vite's default, its build.target.
		expect(widgetConfig.build.cssTarget).toBe(spaConfig.build.cssTarget ?? spaConfig.build.target);
	});

	it("lets the bridge's dark rules reach .fac-fui inside the shadow root", async () => {
		const { css } = await compile("frappe-ui-bridge.css");
		expect(css).toContain(':host([data-theme="dark"]:not(.high-contrast)) .fac-fui');
		expect(css).not.toMatch(/:host\([^)]*\):not/);
	});
});

describe("widget guards", () => {
	it("finds a teleport to the page body", () => {
		expect(findTeleportToBody('<Teleport to="body"><div/></Teleport>')).toBe(true);
		expect(findTeleportToBody('<Teleport :to="teleportTarget">')).toBe(false);
	});

	const transform = (code, id) =>
		widgetGuards().transform.call(
			{
				error(message) {
					throw new Error(message);
				},
			},
			code,
			id
		);

	it("leaves frappe-ui's own components to their scoped stylesheet", () => {
		const code = '<template><div class="flex gap-2"/></template>';
		expect(transform(code, "/x/node_modules/frappe-ui/src/components/Button/Button.vue")).toBeNull();
		expect(() => transform(code, "/x/src/components/A.vue")).toThrow(/flex, gap-2/);
	});

	it("reports Tailwind utilities except the icon sizes the widget defines", () => {
		expect(findTailwindUtilities('<svg class="w-4 h-4"/>')).toEqual([]);
		expect(findTailwindUtilities('<div class="flex items-center px-2 card">')).toEqual(["flex", "items-center", "px-2"]);
	});
});
