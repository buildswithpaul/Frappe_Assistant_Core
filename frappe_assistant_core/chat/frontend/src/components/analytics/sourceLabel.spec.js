import { describe, expect, it } from "vitest";
import { sourceLabel } from "./sourceLabel";

describe("sourceLabel", () => {
	it("names AR's API source after what spends it: Flow and API keys", () => {
		expect(sourceLabel("API")).toBe("Flow & API keys");
	});

	it("keeps every other source as AR names it", () => {
		expect(sourceLabel("Chat")).toBe("Chat");
		expect(sourceLabel("Memory Extraction")).toBe("Memory Extraction");
	});

	it("never throws on an empty source", () => {
		expect(sourceLabel(undefined)).toBe("");
		expect(sourceLabel(null)).toBe("");
	});
});
