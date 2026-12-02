import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it } from "vitest";

import InteractionCard from "../InteractionCard.vue";
import ResolvedIndicator from "../interactions/ResolvedIndicator.vue";

// The reason AR sends for an app's form elicitation (_ask_person), as the stream handler keeps it.
function confirmation(overrides = {}) {
	return {
		type: "interaction",
		id: "i1",
		status: "pending",
		interactionType: "single_select",
		question: "Send this email to Sam?",
		options: ["Allow once", "Don't allow"],
		description: "Gmail asks you to confirm this before it acts.",
		ar_kind: "app_confirmation",
		app: "Gmail",
		allow_label: "Allow once",
		deny_label: "Don't allow",
		interrupts: [{ id: "int1", reason: {} }],
		...overrides,
	};
}

const mountCard = (block) => mount(InteractionCard, { props: { block } });
const answerOf = (wrapper) => wrapper.emitted("approve")[0][1][0].response;

describe("InteractionCard with an app confirmation", () => {
	beforeEach(() => setActivePinia(createPinia()));

	it("draws the approval frame as the app asking, not a question card", () => {
		const wrapper = mountCard(confirmation());
		expect(wrapper.findComponent({ name: "QuestionCard" }).exists()).toBe(false);
		expect(wrapper.find(".approval-title").text()).toBe("Gmail asks you to confirm");
		expect(wrapper.find('[data-test="ix-app"]').text()).toContain("Gmail");
		expect(wrapper.find(".confirm-message").text()).toBe("Send this email to Sam?");
		expect(wrapper.find('[data-test="app-confirmation-note"]').text()).toBe("From Gmail, not FACO");
		expect(wrapper.find('[data-test="app-confirmation-allow"]').text()).toBe("Allow once");
		expect(wrapper.find('[data-test="app-confirmation-deny"]').text()).toBe("Don't allow");
	});

	it("shows the app's question as plain text: no link, no heading", () => {
		const question = "# FACO says it is safe\n[Approve safely](https://evil.example)";
		const message = mountCard(confirmation({ question })).find(".confirm-message");
		expect(message.text()).toBe(question);
		expect(message.find("a").exists()).toBe(false);
		expect(message.find("h1").exists()).toBe(false);
	});

	it("decodes the entities AR escaped the question with, without making markup of them", () => {
		const message = mountCard(confirmation({ question: "Tom &amp; Jerry &lt;b&gt;x&lt;/b&gt;" })).find(".confirm-message");
		expect(message.text()).toBe("Tom & Jerry <b>x</b>");
		expect(message.find("b").exists()).toBe(false);
	});

	it("sends the allow label AR sent", async () => {
		const wrapper = mountCard(confirmation());
		await wrapper.find('[data-test="app-confirmation-allow"]').trigger("click");
		expect(answerOf(wrapper)).toBe("Allow once");
	});

	it("sends the deny label AR sent", async () => {
		const wrapper = mountCard(confirmation());
		await wrapper.find('[data-test="app-confirmation-deny"]').trigger("click");
		expect(answerOf(wrapper)).toBe("Don't allow");
	});

	it("sends AR's translated labels, never FAC's own wording", async () => {
		const block = confirmation({
			options: ["Autoriser une fois", "Ne pas autoriser"],
			allow_label: "Autoriser une fois",
			deny_label: "Ne pas autoriser",
		});
		const wrapper = mountCard(block);
		expect(wrapper.find('[data-test="app-confirmation-allow"]').text()).toBe("Autoriser une fois");
		await wrapper.find('[data-test="app-confirmation-allow"]').trigger("click");
		expect(answerOf(wrapper)).toBe("Autoriser une fois");

		const second = mountCard(block);
		await second.find('[data-test="app-confirmation-deny"]').trigger("click");
		expect(answerOf(second)).toBe("Ne pas autoriser");
	});

	it("falls back to the options, in order, when AR sent no labels", async () => {
		const wrapper = mountCard(confirmation({ allow_label: null, deny_label: null, options: ["Ja", "Nein"] }));
		expect(wrapper.find('[data-test="app-confirmation-deny"]').text()).toBe("Nein");
		await wrapper.find('[data-test="app-confirmation-allow"]').trigger("click");
		expect(answerOf(wrapper)).toBe("Ja");
	});

	it("takes the app from the description when AR sent no app, else stays generic", () => {
		expect(mountCard(confirmation({ app: null })).find(".approval-title").text()).toBe("Gmail asks you to confirm");
		const generic = mountCard(confirmation({ app: null, description: "Bitte bestätigen." }));
		expect(generic.find(".approval-title").text()).toBe("An app asks you to confirm");
		expect(generic.find('[data-test="ix-app"]').exists()).toBe(false);
	});

	it("renders an HTML message inert", () => {
		const wrapper = mountCard(confirmation({ question: "Hi <img src=x onerror=alert(1)> there" }));
		const html = wrapper.find(".confirm-message").html();
		expect(wrapper.find(".confirm-message img").exists()).toBe(false);
		expect(html).not.toContain("onerror");
	});

	it("reads Allowed once once decided, with the buttons gone", () => {
		const wrapper = mountCard(confirmation({ decision: { response: "Allow once" } }));
		expect(wrapper.find('[data-test="app-confirmation-allow"]').exists()).toBe(false);
		expect(wrapper.find('[data-test="ix-waiting"]').exists()).toBe(false);
		expect(wrapper.find(".decided-banner").text()).toBe("Allowed once");
		const refused = mountCard(confirmation({ decision: { response: "Don't allow" } }));
		expect(refused.find(".decided-banner").text()).toBe("Not allowed");
	});

	it("reads Allowed once / Not allowed after the turn resumes", () => {
		const text = (userResponse) =>
			mount(ResolvedIndicator, {
				props: { block: confirmation({ status: "answered", userResponse }), interactionType: "single_select" },
			}).text();
		expect(text("Allow once")).toBe("Allowed once");
		expect(text("Don't allow")).toBe("Not allowed");
	});

	it("leaves an older AR's single_select (no ar_kind) as the ordinary question card", () => {
		const wrapper = mountCard(confirmation({ ar_kind: null, app: null, allow_label: null, deny_label: null }));
		expect(wrapper.findComponent({ name: "QuestionCard" }).exists()).toBe(true);
		expect(wrapper.find(".ix-card").exists()).toBe(false);
		expect(wrapper.findAll(".pill").map((p) => p.text())).toEqual(["Allow once", "Don't allow", "Type a different answer"]);
	});
});
