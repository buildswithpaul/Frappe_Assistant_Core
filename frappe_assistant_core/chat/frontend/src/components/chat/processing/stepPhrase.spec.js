import { describe, expect, it, onTestFinished } from "vitest";
import { toolFailed } from "@/utils/toolResult";
import { stepPhrase } from "./stepPhrase";

// The status toolRowFrom would pass: a failed result is "error" whatever the block says.
const phrase = (tool_name, input = {}, extra = {}, running = false) => {
	const block = { type: "tool_call", tool_name, input, status: running ? "running" : "success", ...extra };
	return stepPhrase(block, { status: toolFailed(block) ? "error" : block.status }).text;
};

// `status` is what toolRowFrom passes for a step that has not succeeded.
const worded = (tool_name, status, input = {}) => stepPhrase({ type: "tool_call", tool_name, input }, { status }).text;

describe("stepPhrase", () => {
	it("uses the present tense while running and the past once done", () => {
		expect(phrase("list_documents", { doctype: "Sales Invoice" }, {}, true)).toBe("Looking up Sales Invoice");
		expect(phrase("list_documents", { doctype: "Sales Invoice" })).toBe("Looked up Sales Invoice");
		expect(phrase("get_document", { doctype: "Sales Invoice", name: "SINV-1" }, {}, true)).toBe("Reading Sales Invoice SINV-1");
		expect(phrase("get_doctype_info", { doctype: "Sales Invoice" }, {}, true)).toBe("Checking the Sales Invoice fields");
		expect(phrase("search_documents", { query: "chairs" }, {}, true)).toBe("Searching for “chairs”");
		expect(phrase("generate_report", { report_name: "General Ledger" })).toBe("Ran the General Ledger report");
		expect(phrase("run_script", {}, {}, true)).toBe("Running a script");
		expect(phrase("browser_get_page_context", {}, {}, true)).toBe("Looking at your page");
	});

	it("never claims a write that did not happen", () => {
		const q = { doctype: "Quotation" };
		expect(phrase("create_document", q, { result: { success: true, name: "QTN-1" } })).toBe("Created Quotation QTN-1");
		expect(phrase("create_document", q, { result: { success: false, error: "no" } })).toBe("Prepared Quotation");
		expect(phrase("create_document", { ...q, validate_only: true }, { result: { validation_passed: true } })).toBe("Checked Quotation");
		expect(phrase("delete_document", { ...q, name: "QTN-1" }, { status: "cancelled" })).toBe("Delete Quotation QTN-1");
		expect(phrase("prod_create_document", q, {}, true)).toBe("Preparing Quotation");
	});

	it("says what a finished delete or document action did", () => {
		const q = { doctype: "Quotation", name: "QTN-1" };
		expect(phrase("delete_document", q, {}, true)).toBe("Preparing to delete Quotation QTN-1");
		expect(phrase("delete_document", q)).toBe("Deleted Quotation QTN-1");
		expect(phrase("document_action", q)).toBe("Submitted Quotation QTN-1");
		expect(phrase("document_action", { ...q, action: "Cancel" })).toBe("Cancelled Quotation QTN-1");
		expect(phrase("document_action", { ...q, action: "reopen" })).toBe("Used Document Action");
		// Only create and update have a dry run, so a stray flag must not hide a real submit.
		expect(phrase("document_action", { ...q, validate_only: true })).toBe("Submitted Quotation QTN-1");
	});

	it("searches for whichever search text the call carries", () => {
		expect(phrase("search_link", { doctype: "Item", txt: "desk" })).toBe("Searched for “desk”");
		expect(phrase("search", { search_term: "desk" })).toBe("Searched for “desk”");
	});

	it("falls back to the tool's own name rather than print a broken value", () => {
		expect(phrase("list_documents", {})).toBe("Used List Documents");
		expect(phrase("list_documents", { doctype: { a: 1 } }, {}, true)).toBe("Using List Documents");
		expect(phrase("prod_list_documents", { doctype: "Item" })).toBe("Used Prod List Documents");
	});

	it("clips a long target and marks it apart from the sentence", () => {
		const part = stepPhrase({ tool_name: "search", input: { query: "x".repeat(200) }, status: "success" }, { status: "success" });
		expect(part.target).toHaveLength(80);
		expect(part.target.endsWith("…")).toBe(true);
		expect(part.prefix).toBe("Searched for “");
		expect(part.suffix).toBe("”");
	});

	it("keeps the target when a translation puts it first", () => {
		onTestFinished(() => delete window.__);
		window.__ = (text, args) => (text === "Looked up {0}" ? `${args[0]} looked up` : text.replace("{0}", args?.[0]));
		expect(phrase("list_documents", { doctype: "Item" })).toBe("Item looked up");
	});

	it("never says a step happened or is happening when it did not", () => {
		expect(worded("send_email", "declined")).toBe("Send Email");
		expect(worded("send_email", "waiting")).toBe("Send Email");
		expect(worded("send_email", "stopped")).toBe("Send Email");
		expect(worded("generate_document", "error")).toBe("Generate Document");
		expect(worded("run_script", "waiting")).toBe("Run Script");
		expect(worded("create_document", "waiting", { doctype: "Quotation" })).toBe("Preparing Quotation");
		expect(worded("create_document", "stopped", { doctype: "Quotation" })).toBe("Prepared Quotation");
		expect(worded("list_documents", "stopped", { doctype: "Item" })).toBe("Looked up Item");
	});
});
