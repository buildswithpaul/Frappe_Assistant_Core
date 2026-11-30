import { describe, expect, it } from "vitest";
import { capabilityCounts, countLabel } from "./capabilityCounts";

describe("capabilityCounts", () => {
	it("labels each measured count", () => {
		const counts = capabilityCounts({
			tool_count: 41,
			skill_count: 6,
			prompt_count: 3,
			resource_count: 120,
		});
		expect(counts.map((c) => c.key)).toEqual(["tools", "skills", "prompts", "resources"]);
		expect(counts.map((c) => c.label)).toEqual([
			"41 tools",
			"6 skills",
			"3 prompts",
			"120 resources",
		]);
	});

	it("uses the singular for one", () => {
		expect(capabilityCounts({ skill_count: 1 })[1].label).toBe("1 skill");
	});

	it("says a missing count was not measured, never zero", () => {
		const counts = capabilityCounts({ tool_count: null });
		expect(counts.every((c) => c.count === null)).toBe(true);
		expect(counts.every((c) => c.label === "not measured yet")).toBe(true);
	});

	it("keeps a measured zero distinct from not measured", () => {
		expect(capabilityCounts({ prompt_count: 0 })[2].label).toBe("0 prompts");
	});
});

describe("countLabel", () => {
	it("returns not measured yet for null", () => {
		expect(countLabel(null, "tool", "tools")).toBe("not measured yet");
	});
});
