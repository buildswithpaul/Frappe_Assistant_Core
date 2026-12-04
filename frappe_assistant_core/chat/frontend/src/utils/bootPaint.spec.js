import { describe, it, expect, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { BOOT_PAINT_KEY, rememberPaint } from "./bootPaint";

const __dirname = dirname(fileURLToPath(import.meta.url));
const indexHtml = readFileSync(join(__dirname, "../../index.html"), "utf8");
const css = readFileSync(join(__dirname, "../styles/quiet-ledger.css"), "utf8");

function tokenValue(selector, token) {
	const block = css.slice(css.indexOf(`${selector} {`));
	return block.match(new RegExp(`${token}:\\s*(#[0-9A-Fa-f]{6})`))[1].toUpperCase();
}

describe("rememberPaint", () => {
	beforeEach(() => {
		localStorage.clear();
		// index.html's inline script sets this before any module runs.
		document.documentElement.setAttribute("data-boot-paint", "light");
	});

	it("remembers a dark theme for the next launch", () => {
		rememberPaint("dark");
		expect(localStorage.getItem(BOOT_PAINT_KEY)).toBe("dark");
	});

	it("paints light for the light and high-contrast themes", () => {
		rememberPaint("high-contrast");
		expect(localStorage.getItem(BOOT_PAINT_KEY)).toBe("light");
	});

	it("hands the background back to the stylesheet once the theme is applied", () => {
		rememberPaint("light");
		expect(document.documentElement.hasAttribute("data-boot-paint")).toBe(false);
	});

	it("survives storage that refuses writes", () => {
		const storage = {
			setItem() {
				throw new Error("QuotaExceededError");
			},
		};
		expect(() => rememberPaint("dark", { storage })).not.toThrow();
	});
});

describe("the launch paint in index.html", () => {
	it("reads the key the app writes", () => {
		expect(indexHtml).toContain(`getItem("${BOOT_PAINT_KEY}")`);
	});

	it("paints the theme tokens' own backgrounds", () => {
		const light = tokenValue(":root", "--ql-bg");
		const dark = tokenValue('[data-theme="dark"]', "--ql-bg");
		expect(indexHtml).toMatch(new RegExp(`data-boot-paint="light"\\]\\s*\\{\\s*background:\\s*${light}`, "i"));
		expect(indexHtml).toMatch(new RegExp(`data-boot-paint="dark"\\]\\s*\\{\\s*background:\\s*${dark}`, "i"));
	});

	it("keeps the sequence Frappe's template guard rejects out of the page", () => {
		expect(indexHtml).not.toContain("._" + "_");
	});
});
