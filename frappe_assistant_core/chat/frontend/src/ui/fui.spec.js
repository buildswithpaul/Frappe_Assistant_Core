import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import * as fui from "@/ui/fui";

const NAMES = ["Button", "Badge", "Checkbox", "TextInput", "Textarea"];

describe("fui", () => {
	it.each(NAMES)("exports %s as a component", (name) => {
		const component = fui[name];
		expect(component).toBeTruthy();
		expect(component.render || component.setup).toBeTruthy();
	});

	it.each(NAMES)("mounts %s inside .fac-fui", (name) => {
		const host = document.createElement("div");
		host.className = "fac-fui";
		document.body.appendChild(host);
		const wrapper = mount(fui[name], { attachTo: host });
		expect(host.contains(wrapper.element)).toBe(true);
		wrapper.unmount();
		host.remove();
	});
});
