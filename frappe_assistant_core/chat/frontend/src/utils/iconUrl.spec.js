import { describe, it, expect } from "vitest";

import { httpsIconUrl } from "./iconUrl";

describe("httpsIconUrl", () => {
	it("keeps https urls and drops everything else", () => {
		expect(httpsIconUrl("https://cdn.example.com/gmail.svg")).toBe("https://cdn.example.com/gmail.svg");
		for (const bad of ["http://cdn.example.com/x.svg", "javascript:alert(1)", "data:image/png;base64,AA", "/files/x.svg", "https://", "", null, undefined, 42]) {
			expect(httpsIconUrl(bad)).toBeNull();
		}
	});
});
