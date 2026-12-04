import { mount } from "@vue/test-utils";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { setActivePinia, createPinia } from "pinia";

vi.mock("@/api/client", () => ({ api: { feedback: {}, documents: {} } }));

import ChatInterface from "./ChatInterface.vue";
import PushInvite from "./PushInvite.vue";

const stubs = { MessageBubble: true, DocumentPreviewPanel: true, PulseCard: true, PushInvite: true };
const card = { type: "interaction", status: "pending", interactionType: "approval" };

function mountWith(messages, isStreaming = false) {
	return mount(ChatInterface, { props: { messages, isStreaming }, global: { stubs } });
}

describe("ChatInterface notification invite", () => {
	beforeEach(() => setActivePinia(createPinia()));

	it("offers notifications while FACO waits on an approval", () => {
		const w = mountWith([{ role: "user" }, { role: "assistant", blocks: [card] }]);
		expect(w.findComponent(PushInvite).exists()).toBe(true);
	});

	it("does not offer during a reply, or once the card is answered", () => {
		expect(mountWith([{ role: "assistant", blocks: [card] }], true).findComponent(PushInvite).exists()).toBe(false);
		const answered = { ...card, decision: "approve" };
		expect(mountWith([{ role: "assistant", blocks: [answered] }]).findComponent(PushInvite).exists()).toBe(false);
	});
});
