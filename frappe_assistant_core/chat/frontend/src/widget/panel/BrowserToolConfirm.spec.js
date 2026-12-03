import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";

import { Button } from "@/ui/fui";
import BrowserToolConfirm from "./BrowserToolConfirm.vue";

describe("BrowserToolConfirm", () => {
	it("tells the user what the tool does, from the shared copy", () => {
		const w = mount(BrowserToolConfirm, { props: { request: { tool_name: "take_screenshot" } } });
		expect(w.text()).toContain("capture what you're looking at");
	});

	it("uses the copy a host brings for a narrower tool", () => {
		const copy = { action: "Look at the page", detail: "FACO wants to look at the page open beside the chat." };
		const w = mount(BrowserToolConfirm, { props: { request: { tool_name: "take_screenshot", copy } } });
		expect(w.text()).toContain("Look at the page");
		expect(w.text()).toContain("page open beside the chat");
		expect(w.text()).not.toContain("what you're looking at");
	});
});

describe("BrowserToolConfirm on frappe-ui", () => {
	const mountConfirm = (request = {}) =>
		mount(BrowserToolConfirm, { props: { request: { tool_name: "take_screenshot", ...request } } });

	it("sits inside the frappe-ui scope", () => {
		expect(mountConfirm().classes()).toContain("fac-fui");
	});

	it("keeps the approve and reject hooks on frappe-ui Buttons", () => {
		const w = mountConfirm();
		const buttons = w.findAllComponents(Button);
		const approve = buttons.find((b) => b.attributes("data-test") === "confirm-approve");
		const reject = buttons.find((b) => b.attributes("data-test") === "confirm-deny");
		expect(approve.classes()).toContain("ql-btn-approve");
		expect(approve.props("variant")).toBe("solid");
		expect(reject.classes()).toContain("ql-btn-reject");
		expect(reject.props("variant")).toBe("subtle");
		expect(w.findAll("button").length).toBe(buttons.length);
	});

	it("keeps both trust links reachable and emits each decision", async () => {
		const w = mountConfirm();
		await w.find("[data-test=confirm-approve]").trigger("click");
		await w.find("[data-test=confirm-deny]").trigger("click");
		await w.find("[data-test=confirm-trust-page]").trigger("click");
		await w.find("[data-test=confirm-trust]").trigger("click");
		expect(w.emitted("decide")).toEqual([["approve"], ["deny"], ["trust_page"], ["trust"]]);
		expect(w.find("[data-test=confirm-trust-page]").text()).toBe("Allow on this page in this chat");
	});

	it("hides Always allow for a host that never trusts past one page", () => {
		const w = mountConfirm({ alwaysAllow: false });
		expect(w.find("[data-test=confirm-trust]").exists()).toBe(false);
		expect(w.find("[data-test=confirm-trust-page]").exists()).toBe(true);
	});
});
