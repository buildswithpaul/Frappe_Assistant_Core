import { describe, it, expect } from "vitest";
import { mount } from "@vue/test-utils";
import SharedFromAppCard from "./SharedFromAppCard.vue";

const share = { text: "Please check these", files: [{ name: "invoice.pdf" }, { name: "aging.xlsx" }] };

describe("SharedFromAppCard", () => {
	it("shows what arrived before anything reaches the composer", () => {
		const wrapper = mount(SharedFromAppCard, { props: { share } });
		expect(wrapper.find('[data-test="shared-text"]').text()).toBe("Please check these");
		expect(wrapper.findAll('[data-test="shared-file"]').map((li) => li.text())).toEqual(["invoice.pdf", "aging.xlsx"]);
	});

	it("asks to add or discard", async () => {
		const wrapper = mount(SharedFromAppCard, { props: { share } });
		await wrapper.find('[data-test="add-share"]').trigger("click");
		await wrapper.find('[data-test="discard-share"]').trigger("click");
		expect(wrapper.emitted("add")).toHaveLength(1);
		expect(wrapper.emitted("discard")).toHaveLength(1);
	});

	it("leaves out the text line for a files-only share", () => {
		const wrapper = mount(SharedFromAppCard, { props: { share: { text: "", files: [{ name: "a.png" }] } } });
		expect(wrapper.find('[data-test="shared-text"]').exists()).toBe(false);
	});
});
