import { describe, expect, it } from "vitest";
import { isBackgroundTool } from "./backgroundTools";

describe("isBackgroundTool", () => {
	it("is true for optional and required task support", () => {
		expect(isBackgroundTool({ execution: { taskSupport: "optional" } })).toBe(true);
		expect(isBackgroundTool({ execution: { taskSupport: "required" } })).toBe(true);
	});

	it("is false for forbidden, absent or malformed execution", () => {
		expect(isBackgroundTool({ execution: { taskSupport: "forbidden" } })).toBe(false);
		expect(isBackgroundTool({ execution: {} })).toBe(false);
		expect(isBackgroundTool({})).toBe(false);
		expect(isBackgroundTool(null)).toBe(false);
	});
});
