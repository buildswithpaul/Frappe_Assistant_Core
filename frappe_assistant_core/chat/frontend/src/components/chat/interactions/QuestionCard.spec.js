import { mount, flushPromises } from "@vue/test-utils";
import { describe, it, expect } from "vitest";

import QuestionCard from "@/components/chat/interactions/QuestionCard.vue";
import { Button, Checkbox, TextInput } from "@/ui/fui";
import { FUI_SCOPE } from "@/constants/frappeUiScope";

const singleSelectBlock = {
	question: 'Which dates did you mean by "25-26"?',
	options: [
		"December 25-26, 2025",
		"A specific month (25th-26th) — please specify which month",
		"Something else — I'll type the exact dates",
	],
};

function mountSingleSelect(block = singleSelectBlock) {
	return mount(QuestionCard, {
		props: { block, interactionType: "single_select" },
	});
}

describe("QuestionCard single_select", () => {
	it("emits the option label when a canned pill is clicked", async () => {
		const wrapper = mountSingleSelect();
		// The first three pills are the canned options.
		const pills = wrapper.findAll(".pill");
		await pills[0].trigger("click");
		expect(wrapper.emitted("respond")[0]).toEqual(["December 25-26, 2025"]);
	});

	it("renders a 'Type a different answer' free-text escape hatch", () => {
		const wrapper = mountSingleSelect();
		const labels = wrapper.findAll(".pill").map((p) => p.text());
		expect(labels).toContain("Type a different answer");
	});

	it("hides the free-text input until the escape hatch is clicked", () => {
		const wrapper = mountSingleSelect();
		expect(wrapper.find(".custom-input-row").exists()).toBe(false);
	});

	it("reveals a text input when the escape hatch is clicked", async () => {
		const wrapper = mountSingleSelect();
		const custom = wrapper.find(".pill-custom");
		await custom.trigger("click");
		await flushPromises();
		expect(wrapper.find(".custom-input-row").exists()).toBe(true);
		expect(wrapper.find(".custom-input-row input").exists()).toBe(true);
	});

	it("emits the typed answer (not an option label) when the user types and sends", async () => {
		const wrapper = mountSingleSelect();
		await wrapper.find(".pill-custom").trigger("click");
		await flushPromises();
		const input = wrapper.find(".custom-input-row input");
		await input.setValue("July 25-26, 2025");
		await wrapper.find(".custom-input-row button").trigger("click");
		expect(wrapper.emitted("respond").at(-1)).toEqual(["July 25-26, 2025"]);
	});

	it("does not emit an empty/whitespace custom answer", async () => {
		const wrapper = mountSingleSelect();
		await wrapper.find(".pill-custom").trigger("click");
		await flushPromises();
		const input = wrapper.find(".custom-input-row input");
		await input.setValue("   ");
		// Send button is disabled for whitespace-only input.
		expect(wrapper.find(".custom-input-row button").attributes("disabled")).toBeDefined();
	});
});

// recordInteractionDecision sets `decision` on the card the moment the user
// answers; the card stays `pending` until the resume is acknowledged, and a
// paused stream's snapshot can land in between (carryCardDecisions).
describe("QuestionCard once answered", () => {
	const decided = { ...singleSelectBlock, placeholder: "", decision: { resolution: "answered" } };

	it("locks every input of a decided card", async () => {
		for (const interactionType of ["single_select", "multi_select", "confirm", "text_input"]) {
			const w = mount(QuestionCard, { props: { block: decided, interactionType } });
			const controls = w.findAll("button, input");
			expect(controls.length).toBeGreaterThan(0);
			for (const control of controls) {
				expect(control.attributes("disabled"), `${interactionType}`).toBeDefined();
			}
		}
	});
});

describe("QuestionCard markdown", () => {
	it("question text renders markdown", () => {
		const block = { question: "Use **bold** here?<script>alert(1)</script>", description: "See `code`" };
		const wrapper = mount(QuestionCard, { props: { block, interactionType: "confirm" } });
		const question = wrapper.find(".question-text");
		expect(question.html()).toContain("<strong>bold</strong>");
		expect(question.text()).not.toContain("**");
		expect(question.html()).not.toContain("<script");
		expect(wrapper.find(".question-description").html()).toContain("<code>code</code>");
	});

	it("renders markdown for every question type", () => {
		for (const interactionType of ["single_select", "multi_select", "text_input"]) {
			const block = { question: "Pick **one**", options: ["a"] };
			const wrapper = mount(QuestionCard, { props: { block, interactionType } });
			expect(wrapper.find(".question-text strong").text()).toBe("one");
		}
	});
});


describe("QuestionCard keeps the picked answer visible", () => {
	// Redmine #34474: tapping an option locked the card and greyed out every pill, the chosen
	// one included, so nothing showed what was picked until the answer came back.
	it("marks the tapped option while the card is locked", async () => {
		const wrapper = mountSingleSelect();
		await wrapper.findAll(".pill")[0].trigger("click");
		await wrapper.setProps({ submitting: true });

		const picked = wrapper.findAll(".pill")[0];
		expect(picked.classes()).toContain("selected");
		expect(picked.attributes("aria-pressed")).toBe("true");
		expect(wrapper.findAll(".pill")[1].classes()).not.toContain("selected");
	});

	it("marks the recorded answer while other questions in the turn are still open", () => {
		const block = { ...singleSelectBlock, decision: { response: "December 25-26, 2025" } };
		const wrapper = mountSingleSelect(block);
		expect(wrapper.findAll(".pill")[0].classes()).toContain("selected");
	});

	it("says Done instead of Send inside a group", async () => {
		const wrapper = mount(QuestionCard, {
			props: { block: { question: "Name?" }, interactionType: "text_input", mode: "group" },
		});
		expect(wrapper.find(".text-input-row button").text()).toBe("Done");
	});
});

describe("QuestionCard confirm inside a group", () => {
	// Live pass: a filled Yes button read as an answer already chosen.
	it("shows Yes and No alike until one is picked", async () => {
		const wrapper = mount(QuestionCard, {
			props: { block: { question: "Include drafts?" }, interactionType: "confirm", mode: "group" },
		});
		const [no, yes] = wrapper.findAll(".confirm-actions button");
		expect(no.classes()).toContain("pill");
		expect(yes.classes()).toContain("pill");
		expect(yes.classes()).not.toContain("ql-btn-approve");
		await yes.trigger("click");
		expect(yes.classes()).toContain("selected");
	});
});

describe("QuestionCard on frappe-ui", () => {
	it("renders option pills as Buttons: picked is solid and pressed, the rest subtle", async () => {
		const wrapper = mountSingleSelect();
		const pills = () =>
			wrapper.findAllComponents(Button).filter((b) => b.classes().includes("pill") && !b.classes().includes("pill-custom"));
		expect(pills()).toHaveLength(3);
		for (const pill of pills()) {
			expect(pill.props("variant")).toBe("subtle");
		}
		await pills()[0].trigger("click");
		expect(pills()[0].props("variant")).toBe("solid");
		expect(pills()[0].attributes("aria-pressed")).toBe("true");
		expect(pills()[1].props("variant")).toBe("subtle");
		expect(pills()[1].attributes("aria-pressed")).toBe("false");
	});

	it("uses frappe-ui Checkboxes for multi_select, toggled by the native input", async () => {
		const block = { question: "Pick", options: ["Amount", "Date"] };
		const wrapper = mount(QuestionCard, { props: { block, interactionType: "multi_select" } });
		expect(wrapper.findAllComponents(Checkbox)).toHaveLength(2);
		await wrapper.find('input[value="Amount"]').setValue(true);
		await wrapper.find('input[value="Date"]').setValue(true);
		await wrapper.find(".submit-btn").trigger("click");
		expect(wrapper.emitted("respond")[0]).toEqual([["Amount", "Date"]]);
	});

	it("uses a frappe-ui TextInput for text_input, keeping initialAnswer and Enter to send", async () => {
		const wrapper = mount(QuestionCard, {
			props: { block: { question: "Name?" }, interactionType: "text_input", initialAnswer: "Acme" },
		});
		expect(wrapper.findComponent(TextInput).exists()).toBe(true);
		const input = wrapper.find(".text-input-row input");
		expect(input.element.value).toBe("Acme");
		await input.setValue("Globex");
		await input.trigger("keydown.enter");
		expect(wrapper.emitted("respond")).toEqual([["Globex"]]);
	});

	it("focuses the free-text input when the escape hatch opens", async () => {
		const wrapper = mount(QuestionCard, {
			props: { block: singleSelectBlock, interactionType: "single_select" },
			attachTo: document.body,
		});
		await wrapper.find(".pill-custom").trigger("click");
		await flushPromises();
		expect(document.activeElement).toBe(wrapper.find(".custom-input-row input").element);
		wrapper.unmount();
	});

	it("emits once when a pill is clicked twice in the same tick", async () => {
		const wrapper = mountSingleSelect();
		const pill = wrapper.findAll(".pill")[0];
		pill.element.click();
		pill.element.click();
		await flushPromises();
		expect(wrapper.emitted("respond")).toHaveLength(1);
	});

	it("emits once when Send is clicked twice in the same tick", async () => {
		const wrapper = mount(QuestionCard, { props: { block: { question: "Name?" }, interactionType: "text_input" } });
		await wrapper.find(".text-input-row input").setValue("Acme");
		const send = wrapper.find(".text-input-row button");
		send.element.click();
		send.element.click();
		await flushPromises();
		expect(wrapper.emitted("respond")).toHaveLength(1);
	});

	it("keeps the approve hook on both Send buttons, for QA and film drivers", async () => {
		const text = mount(QuestionCard, { props: { block: { question: "Name?" }, interactionType: "text_input" } });
		expect(text.find(".text-input-row button.ql-btn-approve").exists()).toBe(true);
		const single = mountSingleSelect();
		await single.find(".pill-custom").trigger("click");
		await flushPromises();
		expect(single.find(".custom-input-row button.ql-btn-approve").exists()).toBe(true);
	});
});

// InteractionCard renders QuestionCard with no InteractionShell around it, so the card's own root has
// to carry the scope frappe-ui's styles are confined to, or its Buttons and inputs show unstyled.
describe("QuestionCard inside the frappe-ui scope", () => {
	it.each(["single_select", "multi_select", "confirm", "text_input"])("scopes the %s card's root", (interactionType) => {
		const block = { question: "Pick", options: ["Amount", "Date"] };
		const wrapper = mount(QuestionCard, { props: { block, interactionType } });
		expect(wrapper.find(".question-block").classes()).toContain(FUI_SCOPE);
	});
});

describe("QuestionCard's write-your-own pill", () => {
	// It must not pass for one of the canned answers: a dashed outline and a pencil set it apart.
	it("is an outline Button with a pencil before its label", () => {
		const wrapper = mountSingleSelect();
		const custom = wrapper.findAllComponents(Button).find((b) => b.classes().includes("pill-custom"));
		expect(custom.props("variant")).toBe("outline");
		const icon = custom.find("svg.pill-custom-icon");
		expect(icon.exists()).toBe(true);
		expect(icon.attributes("aria-hidden")).toBe("true");
		expect(custom.text()).toBe("Type a different answer");
	});
});
