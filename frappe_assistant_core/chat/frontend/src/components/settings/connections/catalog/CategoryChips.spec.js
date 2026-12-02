import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";

import CategoryChips from "./CategoryChips.vue";

// v-model as a parent would bind it: each choice comes back as the new value.
const mountChips = () => {
	const w = mount(CategoryChips, {
		props: {
			modelValue: "",
			categories: ["Productivity", "Communication", "Developer"],
			panelId: "directory-panel",
			"onUpdate:modelValue": (value) => w.setProps({ modelValue: value }),
		},
		attachTo: document.body,
	});
	return w;
};

const tabs = (w) => w.findAll('[role="tab"]');

describe("CategoryChips", () => {
	it("one chip is in the tab order, and arrow keys move and choose", async () => {
		const w = mountChips();
		expect(tabs(w).map((t) => t.attributes("tabindex"))).toEqual(["0", "-1", "-1", "-1"]);
		expect(tabs(w)[0].attributes("aria-controls")).toBe("directory-panel");

		await tabs(w)[0].trigger("keydown", { key: "ArrowRight" });
		expect(w.emitted("update:modelValue").at(-1)).toEqual(["Productivity"]);
		expect(document.activeElement).toBe(tabs(w)[1].element);

		await tabs(w)[1].trigger("keydown", { key: "End" });
		expect(w.emitted("update:modelValue").at(-1)).toEqual(["Developer"]);
		await tabs(w)[3].trigger("keydown", { key: "ArrowRight" });
		expect(w.emitted("update:modelValue").at(-1)).toEqual([""]);
		await tabs(w)[0].trigger("keydown", { key: "ArrowLeft" });
		expect(w.emitted("update:modelValue").at(-1)).toEqual(["Developer"]);
		expect(tabs(w)[3].attributes("tabindex")).toBe("0");
		w.unmount();
	});
});
