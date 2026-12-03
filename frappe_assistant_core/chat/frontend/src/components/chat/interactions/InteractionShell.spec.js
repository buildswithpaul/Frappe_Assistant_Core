import { mount } from "@vue/test-utils";
import { describe, it, expect } from "vitest";

import { FUI_SCOPE } from "@/constants/frappeUiScope";
import { Badge } from "@/ui/fui";
import InteractionShell from "./InteractionShell.vue";
import shellSource from "./InteractionShell.vue?raw";

const mountShell = (props = {}, slots = {}) =>
	mount(InteractionShell, { props: { title: "Send an email to Priya", ...props }, slots });

describe("InteractionShell header", () => {
	it("keeps the QA and film hooks: title, subtitle and the waiting signal", () => {
		const wrapper = mountShell({ subtitle: "FACO will send this from your Gmail account" });
		expect(wrapper.find(".approval-title").text()).toBe("Send an email to Priya");
		expect(wrapper.find(".approval-subtitle").text()).toBe("FACO will send this from your Gmail account");
		expect(wrapper.find('[data-test="ix-waiting"]').exists()).toBe(true);
	});

	it("shows the app chip with a letter tile, or the app's logo", () => {
		const chip = mountShell({ app: { name: "Gmail" } }).find('[data-test="ix-app"]');
		expect(chip.find(".ix-app-name").text()).toBe("Gmail");
		expect(chip.find(".ix-app-logo").text()).toBe("G");
		const logo = mountShell({ app: { name: "Gmail", logo: "/files/gmail.svg" } }).find('[data-test="ix-app"] img');
		expect(logo.attributes("src")).toBe("/files/gmail.svg");
		expect(logo.attributes("alt")).toBe("");
	});

	it("falls back to the initial when the logo fails to load", async () => {
		const wrapper = mountShell({ app: { name: "Gmail", logo: "https://cdn.example.com/gmail.svg" } });
		await wrapper.find('[data-test="ix-app"] img').trigger("error");
		expect(wrapper.find('[data-test="ix-app"] img').exists()).toBe(false);
		expect(wrapper.find('[data-test="ix-app"] .ix-app-logo').text()).toBe("G");
		await wrapper.setProps({ app: { name: "Gmail", logo: "https://cdn.example.com/other.svg" } });
		expect(wrapper.find('[data-test="ix-app"] img').exists()).toBe(true);
	});

	it("puts the logo image on the light logo plate", () => {
		// jsdom does not apply a component's scoped CSS, so the rule is checked in the source.
		expect(shellSource).toMatch(/img\.ix-app-logo\s*\{[^}]*background:\s*var\(--ql-logo-plate\)/);
	});

	it("shows no chip when there is no app", () => {
		expect(mountShell().find('[data-test="ix-app"]').exists()).toBe(false);
	});

	it("shows the risk pill in its tone and colours the waiting dot to match", () => {
		const red = mountShell({ risk: { label: "Can't be undone", tone: "red" } });
		expect(red.find('[data-test="ix-risk"]').text()).toBe("Can't be undone");
		expect(red.find('[data-test="ix-risk"]').classes()).not.toContain("ix-tone-red");
		expect(red.find(".ix-dot").classes()).toContain("ix-tone-red");
		const plain = mountShell();
		expect(plain.find('[data-test="ix-risk"]').exists()).toBe(false);
		expect(plain.find(".ix-dot").classes()).toContain("ix-tone-amber");
	});

	it("drops the waiting signal once decided", () => {
		expect(mountShell({ decided: true }).find('[data-test="ix-waiting"]').exists()).toBe(false);
	});
});

describe("InteractionShell on frappe-ui", () => {
	it("carries the frappe-ui scope class on its root section", () => {
		const wrapper = mountShell();
		expect(wrapper.element.tagName).toBe("SECTION");
		expect(wrapper.classes()).toContain(FUI_SCOPE);
	});

	it("renders the risk pill as a frappe-ui Badge in the amber or red theme", () => {
		const amber = mountShell({ risk: { label: "Sends to 1 person", tone: "amber" } });
		const amberBadge = amber.findComponent('[data-test="ix-risk"]');
		expect(amberBadge.exists()).toBe(true);
		expect(amberBadge.vm.$options.__name ?? amberBadge.vm.$options.name).toBe("Badge");
		expect(amberBadge.props("theme")).toBe("amber");
		const red = mountShell({ risk: { label: "Can't be undone", tone: "red" } });
		expect(red.findComponent('[data-test="ix-risk"]').props("theme")).toBe("red");
	});

	it("renders the waiting signal as a Badge with the dot in its prefix slot", () => {
		const wrapper = mountShell({ risk: { label: "Can't be undone", tone: "red" } });
		const badge = wrapper.findComponent('[data-test="ix-waiting"]');
		expect(badge.exists()).toBe(true);
		expect(badge.findComponent(Badge).exists() || badge.vm.$options.__name === "Badge").toBe(true);
		const prefix = badge.find(".ix-dot");
		expect(prefix.exists()).toBe(true);
		expect(prefix.element.parentElement.className).toContain("shrink-0");
		expect(prefix.classes()).toContain("ix-tone-red");
		expect(badge.text()).toBe("Waiting for you");
	});

	it("keeps a long app name on one line with the ellipsis class", () => {
		const name = "A".repeat(60);
		const chip = mountShell({ app: { name } }).find('[data-test="ix-app"]');
		expect(chip.find(".ix-app-name").text()).toBe(name);
		expect(shellSource).toMatch(/\.ix-app-name\s*\{[^}]*text-overflow:\s*ellipsis/);
	});

	it("sizes the logo chip at 20px", () => {
		expect(shellSource).toMatch(/\.ix-app-logo\s*\{[^}]*width:\s*20px;[^}]*height:\s*20px/);
	});
});

describe("InteractionShell edge and footer", () => {
	it("marks a destructive card and a preview card for their own edges", () => {
		expect(mountShell({ destructive: true }).classes()).toContain("ix-destructive");
		expect(mountShell().classes()).not.toContain("ix-destructive");
		expect(mountShell({ variant: "preview" }).classes()).toContain("ix-preview");
	});

	it("puts the start slot before the buttons, so a toggle or link sits left of them", () => {
		const wrapper = mountShell(
			{},
			{ "actions-start": '<label class="trust-choice">Don\'t ask again</label>', actions: "<button>Send email</button>" },
		);
		const footer = wrapper.find(".ix-actions");
		expect(footer.find(".ix-actions-start .trust-choice").exists()).toBe(true);
		expect(footer.find(".ix-actions-end button").text()).toBe("Send email");
		expect(footer.element.firstElementChild.classList.contains("ix-actions-start")).toBe(true);
	});

	it("renders no footer when a card passes no actions", () => {
		expect(mountShell().find(".ix-actions").exists()).toBe(false);
	});
});
