import DOMPurify from "dompurify";
import { describe, it, expect, vi } from "vitest";

import { htmlPreview, htmlPreviewReport } from "./htmlPreview";

// Parse the result the way the card renders it, so assertions are on the DOM, not substrings.
function render(html) {
	const host = document.createElement("div");
	host.innerHTML = htmlPreview(html);
	return host;
}

describe("htmlPreview", () => {
	it("keeps plain formatting", () => {
		const host = render("<p>Hi <b>there</b></p><ul><li>one</li></ul><table><tr><td>cell</td></tr></table>");
		expect(host.querySelector("p b").textContent).toBe("there");
		expect(host.querySelector("ul li").textContent).toBe("one");
		expect(host.querySelector("table td").textContent).toBe("cell");
	});

	it.each([
		["style tag", "<style>p{color:red}</style><b>x</b>", "style"],
		["script", "<script>alert(1)</script><b>x</b>", "script"],
		["img with onerror", '<img src=x onerror="alert(1)"><b>x</b>', "img"],
		["button", "<button>Go</button><b>x</b>", "button"],
		["video", "<video src=https://e/x poster=https://e/p></video><b>x</b>", "video"],
		["audio", "<audio src=https://e/x></audio><b>x</b>", "audio"],
		["source", "<picture><source srcset=https://e/x><b>x</b></picture>", "picture, source"],
		["track", "<track src=https://e/x><b>x</b>", "track"],
	])("drops %s", (_label, html, selector) => {
		const host = render(html);
		expect(host.querySelector(selector)).toBeNull();
		expect(host.textContent).toContain("x");
	});

	it.each([
		["inline style", '<b style="color:red">x</b>', "[style]"],
		["event handler", '<b onclick="alert(1)">x</b>', "[onclick]"],
		["class", '<div class="fixed inset-0">x</div>', "[class]"],
		["id", '<div id="app">x</div>', "[id]"],
		["table background", '<table background="https://e/x"><tr><td>x</td></tr></table>', "[background]"],
		["srcset", '<span srcset="https://e/x">x</span>', "[srcset]"],
		["src", '<span src="https://e/x">x</span>', "[src]"],
		["data attribute", '<span data-x="1">x</span>', "[data-x]"],
		["aria attribute", '<span aria-label="1">x</span>', "[aria-label]"],
	])("drops the %s attribute but keeps the text", (_label, html, selector) => {
		const host = render(html);
		expect(host.querySelector(selector)).toBeNull();
		expect(host.textContent).toContain("x");
	});

	it("keeps an https href and drops a javascript: href", () => {
		expect(render('<a href="https://e.com">x</a>').querySelector("a").getAttribute("href")).toBe("https://e.com");
		expect(render('<a href="javascript:alert(1)">x</a>').querySelector("a").hasAttribute("href")).toBe(false);
	});

	it("tolerates empty input", () => {
		expect(htmlPreview(null)).toBe("");
	});
});

describe("htmlPreviewReport", () => {
	it("returns the same HTML as htmlPreview, plus what that call dropped", () => {
		const html = '<p>x</p><img src="https://t.example/p.gif"><b class="hidden">y</b>';
		const report = htmlPreviewReport(html);
		expect(report.html).toBe(htmlPreview(html));
		expect(report.removed.map((entry) => entry.element?.nodeName || entry.attribute?.name)).toEqual(
			expect.arrayContaining(["IMG", "class"]),
		);
		expect(htmlPreviewReport("<p>plain</p>").removed.filter((entry) => entry.attribute)).toEqual([]);
	});
});

describe("htmlPreview links", () => {
	it("opens every link in a new tab with noopener noreferrer", () => {
		const host = render('<p><a href="https://example.com/a">one</a> <a href="/b" target="_self" rel="opener">two</a></p>');
		const links = [...host.querySelectorAll("a")];
		expect(links).toHaveLength(2);
		for (const link of links) {
			expect(link.getAttribute("target")).toBe("_blank");
			expect(link.getAttribute("rel")).toBe("noopener noreferrer");
		}
	});

	it("leaves an anchor with no href alone", () => {
		const anchor = render('<a name="top">x</a>').querySelector("a");
		expect(anchor.hasAttribute("target")).toBe(false);
	});

	it("does not leave the hook installed on the shared DOMPurify", () => {
		htmlPreview("<a href='https://example.com'>x</a>");
		// Another caller of the same DOMPurify keeps its links as written.
		const other = DOMPurify.sanitize('<a href="https://example.com">x</a>');
		expect(other).not.toContain("target");
		expect(other).not.toContain("noopener");
	});

	it("removes the hook even when sanitizing throws", () => {
		const spy = vi.spyOn(DOMPurify, "sanitize").mockImplementationOnce(() => {
			throw new Error("boom");
		});
		expect(() => htmlPreview("<a href='https://x.test'>x</a>")).toThrow("boom");
		spy.mockRestore();
		expect(DOMPurify.sanitize('<a href="https://example.com">x</a>')).not.toContain("noopener");
	});
});
