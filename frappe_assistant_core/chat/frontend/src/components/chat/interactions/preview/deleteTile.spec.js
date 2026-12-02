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
	it("names the item by its title, else by its id", () => {
		expect(deleteTile(appBlock("Gmail", "delete_message", { messageId: "m1", subject: "Lunch" }))).toEqual({
			identifier: "Lunch",
			details: [],
			trash: false,
		});
		const event = appBlock("Google Calendar", "delete_event", { calendarId: "primary", eventId: "e-77" });
		expect(deleteTile(event).identifier).toBe("e-77");
	});

	it("knows a trash tool whatever its case", () => {
		expect(deleteTile(appBlock("Google Drive", "Trash_File", { fileId: "f1" }))).toEqual({
			identifier: "f1",
			details: [],
			trash: true,
		});
	});

	it("names another FAC site's record by its doctype and name", () => {
		const block = { ...appBlock("Prod", "delete_document", DELETE_INVOICE), tool_name: "prod_delete_document" };
		expect(deleteTile(block)).toEqual({ identifier: "ACC-SINV-2026-00412", details: ["Sales Invoice"], trash: false });
	});
});
