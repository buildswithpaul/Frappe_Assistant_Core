import { describe, expect, it } from "vitest";
import { formatError, slashFormat } from "./argumentFormat";

// GitHub's AssignCodingAgent prompt, as its MCP server lists it.
const repo = { name: "repo", required: true, description: "The repository to assign tasks in (owner/repo)." };

describe("argumentFormat", () => {
	it("reads the form a description asks for", () => {
		expect(slashFormat(repo.description)).toBe("owner/repo");
		expect(slashFormat("Time period, e.g. Q1 or 2024/25")).toBeNull();
		expect(slashFormat(undefined)).toBeNull();
	});

	it("rejects a repo name without its owner", () => {
		expect(formatError(repo, "frappe_assistant_core")).toBe("Use the form owner/repo");
		expect(formatError(repo, "owner/")).toBe("Use the form owner/repo");
		expect(formatError(repo, "a/b/c")).toBe("Use the form owner/repo");
	});

	it("accepts owner/repo, with spaces around it", () => {
		expect(formatError(repo, " buildswithpaul/Frappe_Assistant_Core ")).toBeNull();
	});

	it("leaves blank values and unhinted fields alone", () => {
		expect(formatError(repo, "")).toBeNull();
		expect(formatError({ name: "title", description: "Issue title" }, "anything")).toBeNull();
	});
});
