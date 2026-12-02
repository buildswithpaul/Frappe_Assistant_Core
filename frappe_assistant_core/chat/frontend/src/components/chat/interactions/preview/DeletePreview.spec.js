import { mount } from "@vue/test-utils";
import { describe, it, expect } from "vitest";

import DeletePreview from "./DeletePreview.vue";
import { deleteTile } from "./deleteTile";
import { DELETE_INVOICE, INVOICE_RECORD, managedBlock } from "./previews.testdata";

const invoice = managedBlock("delete_document", DELETE_INVOICE);

describe("DeletePreview", () => {
	it("strikes through the record it deletes and says it can't be undone", () => {
		const wrapper = mount(DeletePreview, { props: deleteTile(invoice, INVOICE_RECORD) });
		const identifier = wrapper.find('[data-test="delete-identifier"]');
		expect(identifier.text()).toBe("ACC-SINV-2026-00412");
		expect(identifier.element.tagName).toBe("DEL");
		expect(wrapper.find(".record-details").text()).toBe("Sales Invoice · Draft · Crest Hospitality · ₹ 1,18,000.00");
		expect(wrapper.find('[data-test="delete-consequence"]').text()).toBe("Can't be undone");
	});

	// The mock's "linked payments are not affected": FAC can't compute it, so it never says it.
	it("claims nothing about linked records", () => {
		const text = mount(DeletePreview, { props: deleteTile(invoice, INVOICE_RECORD) }).text();
		expect(text).not.toMatch(/linked|payments|not affected/i);
	});

	it("says a trash tool moves the item to the trash", () => {
		const wrapper = mount(DeletePreview, { props: { identifier: "Q4 plan.xlsx", details: [], trash: true } });
		expect(wrapper.find('[data-test="delete-consequence"]').text()).toBe("Moves to trash");
		expect(wrapper.find(".record-details").exists()).toBe(false);
	});

	it("shows only the consequence when nothing names the item", () => {
		const wrapper = mount(DeletePreview, { props: { identifier: "", details: [], trash: false } });
		expect(wrapper.find('[data-test="delete-identifier"]').exists()).toBe(false);
		expect(wrapper.find('[data-test="delete-consequence"]').text()).toBe("Can't be undone");
	});
});
