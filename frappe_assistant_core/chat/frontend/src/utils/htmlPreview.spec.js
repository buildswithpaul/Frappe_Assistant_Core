import { describe, it, expect } from "vitest";

import { htmlPreview } from "./htmlPreview";

describe("htmlPreview", () => {
	it("keeps harmless formatting", () => {
		expect(htmlPreview("<p>Hi <b>there</b></p>")).toBe("<p>Hi <b>there</b></p>");
	});

	it.each([
		["style tag", "<style>p{color:red}</style><b>x</b>", "style"],
		["script", "<script>alert(1)</script><b>x</b>", "script"],
		["img with onerror", '<img src=x onerror="alert(1)"><b>x</b>', "img"],
		["button", "<button>Go</button><b>x</b>", "button"],
		["inline style", '<b style="color:red">x</b>', "style="],
		["event handler", '<b onclick="alert(1)">x</b>', "onclick"],
	])("drops %s", (_label, html, banned) => {
		const out = htmlPreview(html);
		expect(out).toContain("x");
		expect(out).not.toContain(banned);
	});

	it("tolerates empty input", () => {
		expect(htmlPreview(null)).toBe("");
	});
});
