import { describe, expect, it } from "vitest";
import { statusLabel } from "./connectionStatus";

describe("statusLabel", () => {
	// AR User MCP Server `status` options: Active, Inactive, Error, Token Expired.
	it.each([
		["Active", "Connected"],
		["Inactive", "Inactive"],
		["Error", "Error"],
		["Token Expired", "Sign-in expired"],
	])("labels %s", (status, label) => {
		expect(statusLabel({ status })).toBe(label);
	});

	it("reads Unknown for a status AR does not define or omits", () => {
		expect(statusLabel({ status: "Rebooting" })).toBe("Unknown");
		expect(statusLabel({ status: "constructor" })).toBe("Unknown");
		expect(statusLabel({})).toBe("Unknown");
	});

	it("reads Disabled whatever the status when the row is off", () => {
		expect(statusLabel({ status: "Active", enabled: false })).toBe("Disabled");
	});
});

describe("needsAttention", () => {
	it("flags an expired sign-in and an error, nothing else", async () => {
		const { needsAttention } = await import("./connectionStatus");
		expect(needsAttention({ status: "Token Expired" })).toBe(true);
		expect(needsAttention({ status: "Error" })).toBe(true);
		expect(needsAttention({ status: "Active" })).toBe(false);
		// A managed row refreshes its own token.
		expect(needsAttention({ status: "Token Expired", managed: true })).toBe(false);
	});
});
