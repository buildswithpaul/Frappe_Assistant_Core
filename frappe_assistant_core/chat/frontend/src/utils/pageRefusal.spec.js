import { describe, expect, it } from "vitest";
import { MSG_GENERIC } from "@/api/_core";
import { refusalReason } from "./pageRefusal";

const refused = (message, status = 403) => Object.assign(new Error(message), { userMessage: message, status });

describe("refusalReason", () => {
	it("is the server's message for a refused page", () => {
		expect(refusalReason(refused("This page's pack was blocked."))).toBe("This page's pack was blocked.");
	});

	it("is empty for anything that is not a refusal with a message of its own", () => {
		expect(refusalReason(refused("down", 500))).toBe("");
		expect(refusalReason(refused(MSG_GENERIC))).toBe("");
		expect(refusalReason(new Error("plain"))).toBe("");
		expect(refusalReason(null)).toBe("");
	});
});
