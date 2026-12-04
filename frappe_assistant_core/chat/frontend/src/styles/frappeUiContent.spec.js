import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

import fuiConfig, { FUI_COMPONENT_DIRS } from "../../tailwind.frappe-ui.config.js";

// tailwind.frappe-ui.config.js scans only the frappe-ui folders FAC renders. A component used but
// not scanned builds green and ships without its utilities, so this follows every import instead.
const FRONTEND = process.cwd();
const SRC = join(FRONTEND, "src");
const FUI_COMPONENTS = join(FRONTEND, "node_modules/frappe-ui/src/components");
const EXTENSIONS = ["", ".ts", ".js", ".vue", "/index.ts", "/index.js"];

function sourceFiles(dir) {
	return readdirSync(dir).flatMap((entry) => {
		const path = join(dir, entry);
		if (statSync(path).isDirectory()) return sourceFiles(path);
		return /\.(vue|js)$/.test(entry) && !entry.endsWith(".spec.js") ? [path] : [];
	});
}

// Components FAC renders: the @fui/<Name>/ files src/ui/fui.js re-exports, and the components
// pages outside the chat import from the frappe-ui barrel.
function usedComponents() {
	const names = new Set();
	for (const [, name] of readFileSync(join(SRC, "ui/fui.js"), "utf8").matchAll(/@fui\/(\w+)\//g)) names.add(name);
	for (const file of sourceFiles(SRC)) {
		for (const [, list] of readFileSync(file, "utf8").matchAll(/import\s*\{([^}]*)\}\s*from\s*["']frappe-ui["']/g)) {
			for (const name of list.split(",").map((n) => n.trim().split(/\s+as\s+/)[0])) {
				if (/^[A-Z]/.test(name)) names.add(name);
			}
		}
	}
	return [...names].sort();
}

function resolveImport(from, spec) {
	const base = resolve(dirname(from), spec);
	return EXTENSIONS.map((ext) => base + ext).find((path) => existsSync(path) && statSync(path).isFile());
}

// Every file reachable from the given components through relative imports.
function importClosure(names) {
	const seen = new Set();
	const visit = (file) => {
		if (seen.has(file)) return;
		seen.add(file);
		const code = readFileSync(file, "utf8");
		for (const m of code.matchAll(/(?:from\s*|import\s*\(?\s*)["'](\.[^"']+)["']/g)) {
			const target = resolveImport(file, m[1]);
			if (target) visit(target);
		}
	};
	for (const name of names) visit(join(FUI_COMPONENTS, name, `${name}.vue`));
	return [...seen];
}

describe("frappe-ui's Tailwind content", () => {
	const used = usedComponents();

	it("finds the components FAC renders", () => {
		expect(used).toEqual(expect.arrayContaining(["Badge", "Button", "Checkbox", "Dialog", "Switch", "Textarea"]));
	});

	it("scans every component FAC renders", () => {
		expect(used.filter((name) => !FUI_COMPONENT_DIRS.includes(name))).toEqual([]);
	});

	it("scans every template those components import", () => {
		const scannedShared = fuiConfig.content.filter((glob) => glob.includes("/components/shared/"));
		const unscanned = importClosure(used)
			.filter((file) => file.endsWith(".vue"))
			.map((file) => relative(FUI_COMPONENTS, file))
			.filter((path) => {
				const [dir, sub] = path.split("/");
				if (dir === "shared") return !scannedShared.some((glob) => glob.includes(`/shared/${sub}/`));
				return !FUI_COMPONENT_DIRS.includes(dir);
			});
		expect(unscanned).toEqual([]);
	});
});
