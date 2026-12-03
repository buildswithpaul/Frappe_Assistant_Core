import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// vitest runs from the frontend root; import.meta.url is not a file: URL under jsdom.
const SRC = resolve(process.cwd(), "src");
const ROOTS = ["components/chat", "widget", "ui"];
const BARREL_IMPORT = /from\s+["']frappe-ui["']/;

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

	it("scans a real set of files", () => {
		expect(files.length).toBeGreaterThan(10);
	});

	it("keeps the frappe-ui barrel out of chat, widget and ui sources", () => {
		const offenders = files.filter((file) => BARREL_IMPORT.test(readFileSync(file, "utf8")));
		expect(offenders).toEqual([]);
	});
});
