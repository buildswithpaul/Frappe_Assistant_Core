import { describe, expect, it } from "vitest";

import { messageContext } from "@/utils/messageContext";

describe("messageContext", () => {
	it("sends the FAC Page open beside the chat", () => {
		expect(messageContext("line-downtime", null)).toEqual({ type: "fac_page", name: "line-downtime" });
	});

	it("leaves the composer's context alone while no page is open", () => {
		const context = { type: "Document", doctype: "Note", name: "n-1" };
		expect(messageContext(null, context)).toBe(context);
		expect(messageContext(null, null)).toBeNull();
	});
});
