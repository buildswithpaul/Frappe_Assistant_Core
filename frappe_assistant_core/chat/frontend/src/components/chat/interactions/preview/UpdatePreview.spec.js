import { mount } from "@vue/test-utils";
import { describe, it, expect } from "vitest";

import UpdatePreview from "./UpdatePreview.vue";
import { changeRows, updateChanges } from "./updateChanges";
import { TODO_RECORD, UPDATE_TODO } from "./previews.testdata";

const rowsOf = (wrapper) =>
	wrapper.findAll('[data-test="change-row"]').map((row) => ({
		label: row.find(".change-label").text(),
		before: row.find(".change-before").exists() ? row.find(".change-before").text() : null,
		after: row.find(".change-after").text(),
		same: row.find(".change-same").exists(),
	}));

describe("UpdatePreview", () => {
	it("shows each changed field's value now and the value it gets", () => {
		const wrapper = mount(UpdatePreview, { props: { rows: changeRows(updateChanges(UPDATE_TODO), TODO_RECORD.values) } });
		expect(rowsOf(wrapper)).toEqual([
			{ label: "Status", before: "Open", after: "Closed", same: false },
			{ label: "Priority", before: null, after: "Low", same: true },
		]);
		expect(wrapper.find('[data-test="change-row"] .change-arrow').exists()).toBe(true);
	});

	it("shows field → new value when the record could not be read", () => {
		const wrapper = mount(UpdatePreview, { props: { rows: changeRows(updateChanges(UPDATE_TODO), null) } });
		expect(rowsOf(wrapper)).toEqual([
			{ label: "Status", before: null, after: "Closed", same: false },
			{ label: "Priority", before: null, after: "Low", same: false },
		]);
		expect(wrapper.findAll(".change-arrow")).toHaveLength(2);
	});

	it("folds a long value behind Show all", () => {
		const long = "A long description that keeps going. ".repeat(10);
		const wrapper = mount(UpdatePreview, { props: { rows: [{ field: "description", label: "Description", before: null, after: long, unchanged: false }] } });
		expect(wrapper.find(".change-after .value-toggle").exists()).toBe(true);
	});
});
