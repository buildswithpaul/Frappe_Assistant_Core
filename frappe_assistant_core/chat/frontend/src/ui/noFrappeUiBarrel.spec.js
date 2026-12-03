import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// vitest runs from the frontend root; import.meta.url is not a file: URL under jsdom.
const SRC = resolve(process.cwd(), "src");
const ROOTS = ["components/chat", "widget", "ui"];
// `from "frappe-ui"`, a side-effect `import "frappe-ui"` and a dynamic `import("frappe-ui")`.
const BARREL_IMPORT = /(?:\bfrom\s*|\bimport\s*\(?\s*)["']frappe-ui["']/;

function sourceFiles(dir) {
	return readdirSync(dir).flatMap((entry) => {
		const path = join(dir, entry);
		if (statSync(path).isDirectory()) return sourceFiles(path);
		const isSource = /\.(vue|js)$/.test(entry) && !/\.spec\.js$/.test(entry);
		return isSource ? [path] : [];
	});
}

describe("frappe-ui barrel guard", () => {
	const files = ROOTS.flatMap((root) => sourceFiles(join(SRC, root)));

	it("catches a named, side-effect or dynamic import of the barrel, not a subpath", () => {
		const caught = [
			'import { Button } from "frappe-ui";',
			"import 'frappe-ui';",
			'const ui = await import("frappe-ui");',
			"import ( 'frappe-ui' )",
		];
		for (const code of caught) expect(BARREL_IMPORT.test(code), code).toBe(true);
		expect(BARREL_IMPORT.test('import Button from "@fui/Button/Button.vue";')).toBe(false);
		expect(BARREL_IMPORT.test('import preset from "frappe-ui/tailwind";')).toBe(false);
	});

	it("scans a real set of files", () => {
		expect(files.length).toBeGreaterThan(10);
	});

	it("keeps the frappe-ui barrel out of chat, widget and ui sources", () => {
		const offenders = files.filter((file) => BARREL_IMPORT.test(readFileSync(file, "utf8")));
		expect(offenders).toEqual([]);
	});
});
