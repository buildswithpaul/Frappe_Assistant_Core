import { describe, it, expect } from "vitest";

import { deleteTile } from "./deleteTile";
import { DELETE_INVOICE, INVOICE_RECORD, appBlock, managedBlock } from "./previews.testdata";

describe("deleteTile: FAC's own delete_document", () => {
	const block = managedBlock("delete_document", DELETE_INVOICE);

	it("names the record, then its doctype, status and identifying values from the record preview", () => {
		expect(deleteTile(block, INVOICE_RECORD)).toEqual({
			identifier: "ACC-SINV-2026-00412",
			details: ["Sales Invoice", "Draft", "Crest Hospitality", "₹ 1,18,000.00"],
			trash: false,
		});
	});

	it("shows the doctype and name until the record loads, or when it cannot be read", () => {
		expect(deleteTile(block, null)).toEqual({ identifier: "ACC-SINV-2026-00412", details: ["Sales Invoice"], trash: false });
	});

	it("reads a submitted or cancelled record's state from docstatus when it has no status", () => {
		const record = { ...INVOICE_RECORD, status: null, identifying: [], title: "ACC-SINV-2026-00412", docstatus: 2 };
		expect(deleteTile(block, record).details).toEqual(["Sales Invoice", "Cancelled"]);
	});
});

describe("deleteTile: a connected app's delete", () => {
	// Review round 1: a label is the model's word for the item, so it never stands alone as what a
	// delete acts on. The id the call acts on is the struck name; the label sits beside it.
	it("names the item by the id the call acts on, with the model's label as its description", () => {
		const payroll = appBlock("Google Drive", "delete_file", { fileId: "REAL-PAYROLL-ID", title: "old scratch copy" });
		expect(deleteTile(payroll)).toEqual({
			identifier: "REAL-PAYROLL-ID",
			details: ["FACO calls it “old scratch copy”"],
			trash: false,
		});
		const event = appBlock("Google Calendar", "delete_event", { calendarId: "primary", eventId: "0r3g0d3g32p01bg1tdukvma2h8" });
		expect(deleteTile(event)).toEqual({ identifier: "0r3g0d3g32p01bg1tdukvma2h8", details: [], trash: false });
		const longId = "AAMkAGI2THVSAAA=".repeat(6);
		expect(deleteTile(appBlock("Outlook", "delete_message", { messageId: longId })).identifier).toBe(longId);
		expect(deleteTile(appBlock("Acme", "delete_widget", { userId: "me", id: "m1" })).identifier).toBe("m1");
	});

	it("says a label is the model's even when the input has no id", () => {
		expect(deleteTile(appBlock("Acme", "delete_widget", { title: "Old widget" }))).toEqual({
			identifier: "",
			details: ["FACO calls it “Old widget”"],
			trash: false,
		});
	});

	it("never takes a name as the item's label", () => {
		const tile = deleteTile(appBlock("Gmail", "delete_message", { messageId: "m1", name: "Trust me" }));
		expect(tile).toEqual({ identifier: "m1", details: [], trash: false });
		expect(deleteTile(appBlock("Acme", "delete_widget", { name: "Trust me" }))).toEqual({
			identifier: "",
			details: [],
			trash: false,
		});
	});

	it("knows Drive's trash tool whatever its case, and no other app's", () => {
		expect(deleteTile(appBlock("Google Drive", "Trash_File", { fileId: "f1" }))).toEqual({
			identifier: "f1",
			details: [],
			trash: true,
		});
		expect(deleteTile(appBlock("Acme", "trash_note", { noteId: "n1" })).trash).toBe(false);
	});

	it("names another FAC site's record by its doctype and name", () => {
		const block = { ...appBlock("Prod", "delete_document", DELETE_INVOICE), tool_name: "prod_delete_document" };
		expect(deleteTile(block)).toEqual({ identifier: "ACC-SINV-2026-00412", details: ["Sales Invoice"], trash: false });
	});
});
