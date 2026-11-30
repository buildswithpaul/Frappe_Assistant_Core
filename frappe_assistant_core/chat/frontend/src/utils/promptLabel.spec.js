import { describe, it, expect } from "vitest";
import { promptLabel } from "./promptLabel";

describe("promptLabel", () => {
	it("prefers title, then original_name, then name", () => {
		expect(promptLabel({ title: "Review", original_name: "review-pr", name: "GitHub:review-pr" })).toBe("Review");
		expect(promptLabel({ original_name: "review-pr", name: "GitHub:review-pr" })).toBe("review-pr");
		expect(promptLabel({ name: "plain" })).toBe("plain");
	});
});
