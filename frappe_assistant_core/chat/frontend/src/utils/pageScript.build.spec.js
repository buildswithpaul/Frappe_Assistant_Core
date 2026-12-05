import fs from "node:fs";
import path from "node:path";

import { build } from "vite";
import { describe, expect, it } from "vitest";

import viteConfig from "../../vite.config.js";

// The chat ships pageScript.js bundled for the build's target, which lowers async functions into
// generators. Vitest runs the source untouched, so only a test of the bundled module sees that.
async function builtPageScript() {
	const entry = path.resolve(import.meta.dirname, "pageScript.js");
	const config = typeof viteConfig === "function" ? viteConfig({ command: "build", mode: "production" }) : viteConfig;
	const [result] = [].concat(
		await build({
			configFile: false,
			logLevel: "silent",
			build: { target: config.build.target, write: false, minify: false, lib: { entry, formats: ["es"], fileName: "pageScript" } },
		}),
	);
	const built = path.resolve(import.meta.dirname, "../../node_modules/.cache/pageScript.built.mjs");
	fs.mkdirSync(path.dirname(built), { recursive: true });
	fs.writeFileSync(built, result.output[0].code);
	return import(/* @vite-ignore */ built);
}

describe("pageScript as the build ships it", () => {
	it("still runs a script that awaits at its top level", async () => {
		const { awaitsAtTopLevel, compilePageScript } = await builtPageScript();
		const script = "const rows = await Promise.resolve(['WO-1']);\nroot_element.textContent = rows[0];";
		expect(awaitsAtTopLevel(script)).toBe(true);
		const root = { textContent: "" };
		await compilePageScript(script)(root, {}, (s) => s, {});
		expect(root.textContent).toBe("WO-1");
	});
});
