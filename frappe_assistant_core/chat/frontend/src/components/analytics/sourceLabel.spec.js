import { describe, expect, it } from "vitest";
import { sourceLabel } from "./sourceLabel";

describe("sourceLabel", () => {
	it("names AR's API source after what spends it: Flow and API keys", () => {
		expect(sourceLabel("API")).toBe("Flow & API keys");
	});

	it("gives background work plain names", () => {
		expect(sourceLabel("Classifier")).toBe("Choosing a model");
		expect(sourceLabel("Memory Extraction")).toBe("Memory");
		expect(sourceLabel("Embedding")).toBe("Search indexing");
		expect(sourceLabel("Document Summary")).toBe("Document summaries");
	});

	it("keeps every other source as AR names it", () => {
		expect(sourceLabel("Chat")).toBe("Chat");
		expect(sourceLabel("Web Search")).toBe("Web Search");
	});

	it("never throws on an empty source", () => {
		expect(sourceLabel(undefined)).toBe("");
		expect(sourceLabel(null)).toBe("");
	});
});
