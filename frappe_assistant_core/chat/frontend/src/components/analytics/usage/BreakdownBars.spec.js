import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import BreakdownBars from "./BreakdownBars.vue";

const rows = (...values) =>
	values.map((value, index) => ({ key: `k${index}`, label: `Row ${index}`, value, text: String(value) }));
const list = (values, props = {}) => mount(BreakdownBars, { props: { rows: rows(...values), ...props } });
const labels = (wrapper) => wrapper.findAll('[data-test="bar"] .bar-label').map((el) => el.text());
const toggle = (wrapper) => wrapper.find('[data-test="smaller-items"]');

describe("BreakdownBars smaller items", () => {
	it("keeps two or more items under 1% behind one row, which opens them", async () => {
		const wrapper = list([900, 80, 5, 4]);
		expect(labels(wrapper)).toEqual(["Row 0", "Row 1"]);
		expect(toggle(wrapper).text()).toContain("2 smaller items");
		expect(wrapper.get('[data-test="smaller-total"]').text()).toBe("9");
		expect(toggle(wrapper).attributes("aria-expanded")).toBe("false");

		await toggle(wrapper).trigger("click");
		expect(labels(wrapper)).toEqual(["Row 0", "Row 1", "Row 2", "Row 3"]);
		expect(toggle(wrapper).attributes("aria-expanded")).toBe("true");

		await toggle(wrapper).trigger("click");
		expect(labels(wrapper)).toEqual(["Row 0", "Row 1"]);
	});

	it("opens them below the row that was clicked, wherever they stood in the list", async () => {
		const wrapper = list([900, 5, 80, 4]);
		await toggle(wrapper).trigger("click");
		const items = wrapper.findAll("li");
		expect(items.findIndex((li) => li.find('[data-test="smaller-items"]').exists())).toBe(2);
		expect(labels(wrapper)).toEqual(["Row 0", "Row 2", "Row 1", "Row 3"]);
	});

	it("leaves a lone small item in the list, and one of exactly 1%", () => {
		for (const values of [[990, 5], [980, 10, 10]]) {
			const wrapper = list(values);
			expect(labels(wrapper)).toHaveLength(values.length);
			expect(toggle(wrapper).exists()).toBe(false);
		}
	});

	it("groups nothing in a list of zeros", () => {
		expect(labels(list([0, 0, 0]))).toHaveLength(3);
	});

	it("writes the sum the way the rows are written", () => {
		const wrapper = list([900, 5, 4], { format: (count) => `${count} runs` });
		expect(wrapper.get('[data-test="smaller-total"]').text()).toBe("9 runs");
	});

	it("closes again for another list, not for the same one worked out again", async () => {
		const wrapper = list([900, 5, 4]);
		await toggle(wrapper).trigger("click");
		await wrapper.setProps({ rows: rows(900, 5, 4) });
		expect(toggle(wrapper).attributes("aria-expanded")).toBe("true");
		await wrapper.setProps({ rows: rows(900, 5, 4, 3) });
		expect(toggle(wrapper).attributes("aria-expanded")).toBe("false");
	});
});
