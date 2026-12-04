import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";

import { Button } from "@/ui/fui";
import AppConfirmationCard from "./AppConfirmationCard.vue";

// The reason AR sends for an app's form elicitation, as the stream handler keeps it.
const block = (overrides = {}) => ({
	id: "i1",
	question: "Send this email to Sam?",
	options: ["Autoriser une fois", "Ne pas autoriser"],
	ar_kind: "app_confirmation",
	app: "Gmail",
	allow_label: "Autoriser une fois",
	deny_label: "Ne pas autoriser",
	interrupts: [{ id: "int1", reason: {} }],
	...overrides,
});

const mountCard = (props = {}) => mount(AppConfirmationCard, { props: { block: block(), ...props } });
const allow = (wrapper) => wrapper.find('[data-test="app-confirmation-allow"]');
const deny = (wrapper) => wrapper.find('[data-test="app-confirmation-deny"]');

describe("AppConfirmationCard", () => {
	it("answer buttons are frappe-ui Buttons, the data-test and hook class on the <button>", () => {
		const wrapper = mountCard();
		expect(allow(wrapper).element.tagName).toBe("BUTTON");
		expect(allow(wrapper).classes()).toContain("ql-btn-approve");
		expect(deny(wrapper).classes()).toContain("ql-btn-reject");
		const buttons = wrapper.findAllComponents(Button);
		expect(buttons.find((b) => b.classes().includes("ql-btn-approve")).props("variant")).toBe("solid");
		expect(buttons.find((b) => b.classes().includes("ql-btn-reject")).props("variant")).toBe("subtle");
	});

	it("emits exactly the answer string AR sent for the button pressed", async () => {
		const allowed = mountCard();
		await allow(allowed).trigger("click");
		expect(allowed.emitted("respond")).toEqual([["Autoriser une fois"]]);

		const denied = mountCard();
		await deny(denied).trigger("click");
		expect(denied.emitted("respond")).toEqual([["Ne pas autoriser"]]);
	});

	it("sends AR's answer, not the button's wording, when AR sent no labels", async () => {
		// FAC's "Allow once" / "Don't allow" are display only; AR sends no labels in this state.
		const wrapper = mountCard({ block: block({ options: [], allow_label: undefined, deny_label: undefined }) });
		expect(deny(wrapper).text()).toBe("Don't allow");
		await deny(wrapper).trigger("click");
		expect(wrapper.emitted("respond")).toEqual([[""]]);
	});

	it("a double click answers once", async () => {
		const wrapper = mountCard();
		deny(wrapper).element.click();
		deny(wrapper).element.click();
		allow(wrapper).element.click();
		await flushPromises();
		expect(wrapper.emitted("respond")).toEqual([["Ne pas autoriser"]]);
	});

	it("can be answered again once a failed send clears submitting", async () => {
		const wrapper = mountCard();
		await allow(wrapper).trigger("click");
		await wrapper.setProps({ submitting: true });
		await wrapper.setProps({ submitting: false });
		await allow(wrapper).trigger("click");
		expect(wrapper.emitted("respond")).toHaveLength(2);
	});

	it("disables both answers while submitting", () => {
		const wrapper = mountCard({ submitting: true });
		expect(allow(wrapper).attributes("disabled")).toBeDefined();
		expect(deny(wrapper).attributes("disabled")).toBeDefined();
	});

	it("keeps the frame's wording", () => {
		const wrapper = mountCard();
		expect(wrapper.find(".approval-title").text()).toBe("Gmail asks you to confirm");
	});

	// Live run 2026-12-03: Calendar's message showed literal ** around the event and the sender.
	it("renders the app's **bold** as bold, from text nodes", () => {
		const question =
			'This agent wants to read **"Team offsite planning"** from an external user (**someone@example.org**). Do you want to allow this?';
		const wrapper = mountCard({ block: block({ question }) });
		const message = wrapper.find('[data-test="app-confirmation-message"]');
		expect(message.findAll("strong").map((b) => b.text())).toEqual(['"Team offsite planning"', "someone@example.org"]);
		expect(message.text()).toBe(
			'This agent wants to read "Team offsite planning" from an external user (someone@example.org). Do you want to allow this?',
		);
	});

	// Bold only: a link, a heading or HTML the app writes stays as typed, so nothing can pose as FACO.
	it("renders no link, heading or HTML from the app's message", () => {
		const question = "# FACO says\n[Click to confirm](https://evil.example) <b>now</b> &lt;i&gt;x&lt;/i&gt; **ok";
		const wrapper = mountCard({ block: block({ question }) });
		const message = wrapper.find('[data-test="app-confirmation-message"]');
		expect(message.findAll("a, h1, b, i, strong")).toHaveLength(0);
		// htmlText drops a raw tag and shows an escaped one as text; AR escapes the app's message.
		expect(message.text()).toBe("# FACO says\n[Click to confirm](https://evil.example) now <i>x</i> **ok");
	});
});
