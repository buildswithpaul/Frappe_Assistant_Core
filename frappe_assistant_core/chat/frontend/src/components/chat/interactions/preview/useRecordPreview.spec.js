import { describe, it, expect, vi, beforeEach } from "vitest";
import { flushPromises } from "@vue/test-utils";

const recordPreview = vi.fn();
vi.mock("@/api/client", () => ({ api: { records: { preview: (...a) => recordPreview(...a) } } }));

import { useRecordPreview } from "./useRecordPreview";
import { DELETE_INVOICE, UPDATE_TODO, appBlock, managedBlock } from "./previews.testdata";

const RECORD = { doctype: "Sales Invoice", name: DELETE_INVOICE.name, title: "Blue Harbor" };

// What the card passes it: its block and the kind previewKind gave that block.
const load = async (block, kind) => {
	const loaded = useRecordPreview(() => block, () => kind);
	await flushPromises();
	return loaded.record;
};

beforeEach(() => {
	recordPreview.mockReset().mockResolvedValue(RECORD);
});

describe("useRecordPreview fetches", () => {
	it("once for a pending managed delete, and keeps what it returns", async () => {
		const record = await load(managedBlock("delete_document", DELETE_INVOICE), "delete");
		expect(recordPreview).toHaveBeenCalledTimes(1);
		expect(recordPreview).toHaveBeenCalledWith("Sales Invoice", DELETE_INVOICE.name, []);
		expect(record.value).toEqual(RECORD);
	});

	it("once for a pending managed update, asking for the changed fields", async () => {
		await load(managedBlock("update_document", UPDATE_TODO), "update");
		expect(recordPreview).toHaveBeenCalledTimes(1);
		expect(recordPreview).toHaveBeenCalledWith("ToDo", "TD-1", ["status", "priority"]);
	});

	it("nothing for a decided card, which keeps the call's own values", async () => {
		const block = managedBlock("delete_document", DELETE_INVOICE);
		await load({ ...block, decision: { resolution: "rejected" } }, "delete");
		await load({ ...block, status: "approved" }, "delete");
		expect(recordPreview).not.toHaveBeenCalled();
	});

	it("nothing for an app's tool, even another FAC site's delete_document", async () => {
		await load(appBlock("Google Drive", "trash_file", { fileId: "f1" }), "delete");
		await load(appBlock("Prod", "delete_document", DELETE_INVOICE), "delete");
		expect(recordPreview).not.toHaveBeenCalled();
	});

	it("nothing for an app's tool whose keys only the interrupt reason carries", async () => {
		// A block rebuilt from the server has app_tool under interrupts[0].reason only.
		const { app, app_tool, ...rebuilt } = appBlock("Prod", "delete_document", DELETE_INVOICE);
		await load(rebuilt, "delete");
		expect(recordPreview).not.toHaveBeenCalled();
	});

	it("nothing for a kind that shows no record", async () => {
		await load(managedBlock("delete_document", DELETE_INVOICE), "message");
		expect(recordPreview).not.toHaveBeenCalled();
	});

	it("leaves the record null when the preview throws", async () => {
		recordPreview.mockRejectedValue(new Error("no access"));
		const record = await load(managedBlock("delete_document", DELETE_INVOICE), "delete");
		expect(record.value).toBeNull();
	});
});
