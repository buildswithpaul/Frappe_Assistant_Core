import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// interactionButtons.css styled the old hand-rolled .ql-btn buttons. The cards are on frappe-ui Buttons
// now, and a stale import would paint over them again.
const SRC = resolve(process.cwd(), "src");
const OLD_CSS_IMPORT = /interactionButtons\.css/;
const SOURCE = /\.(vue|js|ts|css)$/;

function sourceFiles(dir) {
	return readdirSync(dir).flatMap((entry) => {
		const path = join(dir, entry);
		if (statSync(path).isDirectory()) return sourceFiles(path);
		return SOURCE.test(entry) && !entry.endsWith("noOldButtonCss.spec.js") ? [path] : [];
	});
}

describe("the old button stylesheet stays deleted", () => {
	it("matches an import of it in a style tag, an import statement or an @import", () => {
		expect(OLD_CSS_IMPORT.test('<style src="./interactionButtons.css"></style>')).toBe(true);
		expect(OLD_CSS_IMPORT.test('import "../interactions/interactionButtons.css";')).toBe(true);
		expect(OLD_CSS_IMPORT.test('<style src="./decisionButtons.css"></style>')).toBe(false);
	});

	it("is imported by no file under src", () => {
		const files = sourceFiles(SRC);
		expect(files.length).toBeGreaterThan(50);
		expect(files.filter((f) => OLD_CSS_IMPORT.test(readFileSync(f, "utf8")))).toEqual([]);
	});
});
