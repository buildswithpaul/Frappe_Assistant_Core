import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { records } from "@/api/domains/records.js";

describe("records.preview", () => {
	beforeEach(() => {
		global.fetch = vi.fn().mockResolvedValue({
			ok: true,
			json: async () => ({ message: { title: "Acme", values: { territory: "India" } } }),
		});
	});
	afterEach(() => vi.restoreAllMocks());

	it("GETs the endpoint with the fields as a JSON string and unwraps the message", async () => {
		const res = await records.preview("Customer", "Acme", ["territory"]);
		expect(res.title).toBe("Acme");
		const [url, opts] = global.fetch.mock.calls[0];
		expect(opts.method).toBe("GET");
		const parsed = new URL(url, "http://x");
		expect(parsed.pathname).toBe("/api/method/frappe_assistant_core.chat.api.record_preview");
		expect(parsed.searchParams.get("doctype")).toBe("Customer");
		expect(parsed.searchParams.get("name")).toBe("Acme");
		expect(JSON.parse(parsed.searchParams.get("fields"))).toEqual(["territory"]);
	});
});
