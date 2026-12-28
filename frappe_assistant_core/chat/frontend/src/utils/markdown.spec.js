import { describe, it, expect, onTestFinished } from "vitest";
import { ensureHljs, renderFindingsMarkdown, renderMarkdown, renderNotificationMarkdown } from "./markdown.js";

const XSS_PAYLOAD = "**bold** [link](https://example.com) <img src=x onerror=alert(1)>";

describe("renderMarkdown (chat path)", () => {
	it("strips event handlers but keeps <img> — chat needs images", () => {
		const html = renderMarkdown(XSS_PAYLOAD);
		expect(html).toContain("<strong>bold</strong>");
		expect(html).toContain('<a href="https://example.com">link</a>');
		expect(html).toContain("<img");
		expect(html).not.toContain("onerror");
	});
});

describe("renderNotificationMarkdown (notification path)", () => {
	it("strips <img> entirely, keeps other markdown", () => {
		const html = renderNotificationMarkdown(XSS_PAYLOAD);
		expect(html).toContain("<strong>bold</strong>");
		expect(html).toContain('<a href="https://example.com">link</a>');
		expect(html).not.toContain("<img");
		expect(html).not.toContain("onerror");
	});
});

// A helper's findings are model output that quotes records other people can write.
describe("renderFindingsMarkdown (what a helper found)", () => {
	const rendered = (content) => {
		const box = document.createElement("div");
		box.innerHTML = renderFindingsMarkdown(content);
		return box;
	};
	// Anything that fetches, restyles the page or asks for input.
	const LOADS_OR_RESTYLES =
		"img, picture, source, video, audio, input, svg, image, iframe, object, embed, form, " +
		"button, style, link, [style], [src], [srcset], [poster], [background]";

	it.each([
		["a style url()", '<div style="background:url(https://example.invalid/a.png)">inside</div>'],
		["a style element", "<style>body{background:url(https://example.invalid/a.png)}</style>"],
		["a video poster", '<video poster="https://example.invalid/a.png"></video>'],
		["an image input", '<input type="image" src="https://example.invalid/a.png">'],
		["an svg image", '<svg><image href="https://example.invalid/a.png"></image></svg>'],
		["a markdown image", "![x](https://example.invalid/a.png)"],
		["a picture source", '<picture><source srcset="https://example.invalid/a.png"></picture>'],
		["a table background", '<table background="https://example.invalid/a.png"><tr><td>c</td></tr></table>'],
	])("leaves nothing to load or restyle from %s", (_name, payload) => {
		const box = rendered(`before\n\n${payload}\n\nafter`);
		expect(box.querySelector(LOADS_OR_RESTYLES)).toBe(null);
		expect(box.innerHTML).not.toContain("example.invalid");
		expect(box.textContent).toContain("before");
		expect(box.textContent).toContain("after");
	});

	it("keeps no data or aria attribute, or other attribute, that markdown does not write", () => {
		const box = rendered('<span id="app" data-route="/x" aria-hidden="true" title="t">plain</span>');
		expect(box.querySelector("span").attributes).toHaveLength(0);
		expect(box.textContent).toContain("plain");
	});

	it.each([
		["a link laid over the window", '<a class="fixed inset-0 z-50 bg-ql-bg" href="https://evil.invalid">x</a>'],
		["a widget scope around utilities", '<div class="fac-fui"><div class="fixed inset-0 z-50">x</div></div>'],
	])("keeps no class of the app's from %s", (_name, payload) => {
		const box = rendered(payload);
		expect(box.textContent).toContain("x");
		expect(box.querySelector("[class]")).toBe(null);
	});

	it("keeps the renderer's own classes among others", () => {
		const box = rendered('<span class="fixed hljs-title  function_ inset-0 language-c++">x</span>');
		expect(box.querySelector("span").getAttribute("class")).toBe("hljs-title function_ language-c++");
	});

	it("leaves every other DOMPurify caller its classes", () => {
		const html = '<div class="fixed">x</div>';
		renderFindingsMarkdown(html);
		expect(renderMarkdown(html)).toContain('class="fixed"');
		expect(renderNotificationMarkdown(html)).toContain('class="fixed"');
	});

	it("still renders a table", () => {
		const box = rendered("| Invoice | Amount |\n|---|--:|\n| SINV-0001 | 1,200.00 |");
		expect(box.querySelector(".md-table-scroll table thead th").textContent).toBe("Invoice");
		const cells = box.querySelectorAll("tbody td");
		expect(cells[0].getAttribute("class")).toBe("md-nowrap");
		expect(cells[1].getAttribute("class")).toBe("md-nowrap md-num");
		expect(cells[1].getAttribute("align")).toBe("right");
	});

	it("still renders a code block, highlighted once highlight.js has loaded", async () => {
		await ensureHljs();
		const code = rendered("```python\nimport frappe\n```").querySelector("pre code");
		expect(code.getAttribute("class")).toBe("hljs language-python");
		expect(code.querySelector("span.hljs-keyword").textContent).toBe("import");
	});

	// highlight.js marks the parts of a dotted scope with trailing underscores.
	it("keeps the classes highlight.js writes for a class and what it inherits", async () => {
		await ensureHljs();
		const code = rendered("```python\nclass Invoice(Document):\n    pass\n```");
		expect([...code.querySelectorAll("span.hljs-title")].map((el) => el.getAttribute("class"))).toEqual([
			"hljs-title class_",
			"hljs-title class_ inherited__",
		]);
	});

	it("still renders links and lists, and links this site as chat does", () => {
		window.site_url = "http://erp.example.com";
		onTestFinished(() => delete window.site_url);
		const box = rendered(
			"3. [Acme](https://example.com/acme)\n4. [the invoice](http://erp.example.com/desk/sales-invoice/1)"
		);
		expect(box.querySelector("ol").getAttribute("start")).toBe("3");
		expect([...box.querySelectorAll("li a")].map((a) => a.getAttribute("href"))).toEqual([
			"https://example.com/acme",
			"/desk/sales-invoice/1",
		]);
	});

	it("drops a script link", () => {
		const link = rendered("[run](javascript:alert(1))").querySelector("a");
		expect(link.textContent).toBe("run");
		expect(link.hasAttribute("href")).toBe(false);
	});
});
