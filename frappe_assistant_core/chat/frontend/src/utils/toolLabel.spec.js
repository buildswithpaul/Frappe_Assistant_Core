import { describe, it, expect } from "vitest";

import { fieldLabel, humanToolName, plainDescription, titleWord, toolVerb } from "./toolLabel";
import { formatToolName } from "@/components/chat/processingSummary";

describe("titleWord", () => {
	it("capitalises words and keeps acronyms upper case", () => {
		expect(["crm", "pdf", "sql", "mcp", "api", "url", "lead"].map(titleWord)).toEqual([
			"CRM", "PDF", "SQL", "MCP", "API", "URL", "Lead",
		]);
	});

	it("is what the processing summary uses", () => {
		expect(formatToolName("get_crm_activity")).toBe("Get CRM Activity");
	});
});

describe("fieldLabel", () => {
	it("is still exported from toolView", async () => {
		const view = await import("@/components/chat/toolblock/toolView");
		expect(view.fieldLabel).toBe(fieldLabel);
		expect(fieldLabel("default_currency")).toBe("Default currency");
	});
});

describe("humanToolName", () => {
	it("splits snake_case and camelCase into sentence case", () => {
		expect(humanToolName("create_event")).toBe("Create event");
		expect(humanToolName("apply_sensitive_thread_label")).toBe("Apply sensitive thread label");
		expect(humanToolName("sendMessage")).toBe("Send message");
	});
});

describe("plainDescription", () => {
	it("keeps the first sentence and strips backticks and emphasis", () => {
		expect(plainDescription("Creates a `calendar` **event**. Needs a title.")).toBe("Creates a calendar event.");
		expect(plainDescription("No full stop here")).toBe("No full stop here");
		expect(plainDescription(null)).toBe("");
	});
});

describe("toolVerb", () => {
	it.each([
		["send_message", "Send", "send"],
		["reply_to_thread", "Reply", "reply"],
		["forward_email", "Forward", "forward"],
		["create_draft", "Save draft", "draft"],
		["update_draft", "Save draft", "draft"],
		["create_event", "Create", "create"],
		["update_event", "Save changes", "update"],
		["delete_event", "Delete", "delete"],
		["trash_file", "Delete", "delete"],
		["remove_label", "Approve", "generic"],
		["list_events", "Approve", "generic"],
	])("%s -> %s", (tool, verb, kind) => {
		expect(toolVerb(tool)).toEqual({ verb, kind });
	});
});
