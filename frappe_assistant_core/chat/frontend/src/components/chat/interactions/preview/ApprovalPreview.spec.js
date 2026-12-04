import { mount, flushPromises } from "@vue/test-utils";
import { describe, it, expect, vi, beforeEach } from "vitest";

const recordPreview = vi.fn();
vi.mock("@/api/client", () => ({
	api: {
		records: { preview: (...a) => recordPreview(...a) },
		tools: {
			currentCode: vi.fn().mockRejectedValue(new Error("not fetched")),
			fieldPlacement: vi.fn().mockRejectedValue(new Error("not fetched")),
			codeGoingLive: vi.fn().mockResolvedValue([]),
		},
	},
}));

import ApprovalPreview from "./ApprovalPreview.vue";
import { previewKind } from "./previewKind";
import { recordTarget } from "./useRecordPreview";
import {
	CALENDAR_CREATE_EVENT,
	DELETE_INVOICE,
	GMAIL_SEND_FULL,
	INVOICE_RECORD,
	TODO_RECORD,
	UPDATE_TODO,
	appBlock,
	managedBlock,
} from "./previews.testdata";

const mountPreview = (block) => mount(ApprovalPreview, { props: { block, kind: previewKind(block) } });
// A change row as a person reads it: "Status Open → Closed", or "Status → Closed" with no value now.
const rowText = (row) =>
	[".change-label", ".change-before", ".change-arrow", ".change-after"]
		.map((selector) => row.find(selector))
		.filter((part) => part.exists())
		.map((part) => part.text())
		.join(" ");
const changeTexts = (wrapper) => wrapper.findAll('[data-test="change-row"]').map(rowText);

beforeEach(() => {
	recordPreview.mockReset();
});

describe("ApprovalPreview: FAC's own records", () => {
	it("asks for the record a delete names, then shows it struck through", async () => {
		recordPreview.mockResolvedValue(INVOICE_RECORD);
		const wrapper = mountPreview(managedBlock("delete_document", DELETE_INVOICE));
		await flushPromises();
		expect(recordPreview).toHaveBeenCalledWith("Sales Invoice", "ACC-SINV-2026-00412", []);
		expect(wrapper.find('[data-test="delete-identifier"]').text()).toBe("ACC-SINV-2026-00412");
		expect(wrapper.find(".record-details").text()).toContain("Crest Hospitality");
	});

	it("asks for the fields an update changes, then shows before and after", async () => {
		recordPreview.mockResolvedValue(TODO_RECORD);
		const wrapper = mountPreview(managedBlock("update_document", UPDATE_TODO));
		await flushPromises();
		expect(recordPreview).toHaveBeenCalledWith("ToDo", "TD-1", ["status", "priority"]);
		expect(changeTexts(wrapper)[0]).toBe("Status Open → Closed");
	});

	// record_preview throws for no read access, a missing record or a failed call (spec §5.6).
	it("falls back to the doctype and name, or field → new value, when the record can't be read", async () => {
		recordPreview.mockRejectedValue(new Error("You do not have permission to read Sales Invoice"));
		const deletion = mountPreview(managedBlock("delete_document", DELETE_INVOICE));
		const update = mountPreview(managedBlock("update_document", UPDATE_TODO));
		await flushPromises();
		expect(deletion.find('[data-test="delete-identifier"]').text()).toBe("ACC-SINV-2026-00412");
		expect(deletion.find(".record-details").text()).toBe("Sales Invoice");
		expect(changeTexts(update)).toEqual(["Status → Closed", "Priority → Low"]);
	});

	it("has no fields to open beyond the record a delete names", async () => {
		recordPreview.mockResolvedValue(INVOICE_RECORD);
		const wrapper = mountPreview(managedBlock("delete_document", DELETE_INVOICE));
		await flushPromises();
		expect(wrapper.find('[data-test="preview-show-fields"]').exists()).toBe(false);
		expect(wrapper.find(".approval-details").exists()).toBe(false);
	});
});

describe("ApprovalPreview: a connected app's action", () => {
	it("previews a Gmail send from its input, and fetches nothing", () => {
		const wrapper = mountPreview(appBlock("Gmail", "send_message", GMAIL_SEND_FULL));
		expect(wrapper.find(".message-subject").text()).toBe("Overdue invoices — November");
		expect(wrapper.find('[data-test="message-attachments"]').text()).toBe("2 attachments");
		expect(recordPreview).not.toHaveBeenCalled();
	});

	it("previews a calendar event, with every field one click away", async () => {
		const wrapper = mountPreview(appBlock("Google Calendar", "create_event", CALENDAR_CREATE_EVENT));
		expect(wrapper.find(".event-title").text()).toBe("FAC connector test");
		const toggle = wrapper.find('[data-test="preview-show-fields"]');
		expect(toggle.text()).toBe("Show all fields");
		expect(wrapper.find(".approval-details").exists()).toBe(false);

		await toggle.trigger("click");
		expect(toggle.attributes("aria-expanded")).toBe("true");
		expect(toggle.text()).toBe("Hide fields");
		const values = wrapper.findAll(".approval-details .field-value").map((value) => value.text());
		expect(values).toContain("primary");
		expect(values).toContain("AVAILABILITY_UNSPECIFIED");
		// Every field at once: the list under a preview has no second "Show all fields".
		expect(wrapper.find(".approval-details .field-toggle").exists()).toBe(false);
	});

	it("previews an app delete from its input, and fetches nothing", () => {
		const wrapper = mountPreview(appBlock("Google Drive", "trash_file", { fileId: "f1", title: "Q4 plan.xlsx" }));
		// The id is what the call acts on; the model's label sits beside it, said as the model's.
		expect(wrapper.find('[data-test="delete-identifier"]').text()).toBe("f1");
		expect(wrapper.find(".record-details").text()).toBe("FACO calls it “Q4 plan.xlsx”");
		expect(wrapper.find('[data-test="delete-consequence"]').text()).toBe("Moves to Trash");
		expect(recordPreview).not.toHaveBeenCalled();
	});
});

describe("recordTarget", () => {
	it("names the record and the fields to read while the card waits", () => {
		const block = managedBlock("update_document", UPDATE_TODO);
		expect(recordTarget(block, "update")).toEqual({ doctype: "ToDo", name: "TD-1", fields: ["status", "priority"] });
	});

	// blockHandlers sets `decision` on the user's click, then `status` to the resolution once AR resumes.
	it("asks for nothing once the card is decided or resolved", () => {
		const block = managedBlock("delete_document", DELETE_INVOICE);
		expect(recordTarget({ ...block, decision: { resolution: "rejected" } }, "delete")).toBeNull();
		expect(recordTarget({ ...block, status: "approved" }, "delete")).toBeNull();
		expect(recordTarget({ ...block, status: "pending" }, "delete")).not.toBeNull();
	});
});
