import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { semanticColors } from "frappe-ui/tailwind/tokens";

// FAC styles that borrow frappe-ui's colour variables must name ones frappe-ui 1.0 still defines. A
// removed name (--ink-white became --ink-base) is an unset variable: the rule silently does nothing.
const SRC = resolve(process.cwd(), "src");
const SOURCE = /\.(vue|css)$/;
const FUI_VAR = /var\(\s*(--(?:surface|ink|outline)-[a-z0-9-]+)/g;

const defined = new Set(
	Object.entries(semanticColors.light).flatMap(([category, names]) => Object.keys(names).map((n) => `--${category}-${n}`)),
);

function sourceFiles(dir) {
	return readdirSync(dir).flatMap((entry) => {
		const path = join(dir, entry);
		if (statSync(path).isDirectory()) return sourceFiles(path);
		return SOURCE.test(entry) ? [path] : [];
	});
}

describe("frappe-ui colour variables used in FAC styles", () => {
	it("knows frappe-ui's names and not the removed ones", () => {
		expect(defined.has("--ink-base")).toBe(true);
		expect(defined.has("--surface-gray-10")).toBe(true);
		expect(defined.has("--ink-white")).toBe(false);
	});

	it("are all defined by frappe-ui", () => {
		const files = sourceFiles(SRC);
		expect(files.length).toBeGreaterThan(50);
		const unknown = files.flatMap((file) =>
			[...readFileSync(file, "utf8").matchAll(FUI_VAR)]
				.map((m) => m[1])
				.filter((name) => !defined.has(name))
				.map((name) => `${file.slice(SRC.length + 1)}: ${name}`),
		);
		expect(unknown).toEqual([]);
	});
});
