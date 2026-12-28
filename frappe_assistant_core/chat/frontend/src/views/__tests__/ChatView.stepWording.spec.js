import { describe, it, expect, vi, beforeEach } from "vitest";
import { shallowMount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { nextTick, reactive } from "vue";

vi.mock("vue-router", () => ({
	useRoute: () => reactive({ params: {}, query: {}, name: "chat" }),
	useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("@/composables/useStreaming", () => ({ useStreaming: vi.fn(), reconnectSocket: vi.fn() }));
vi.mock("@/composables/useChatViewInit", () => ({ useChatViewInit: vi.fn() }));
vi.mock("@/api/client", () => ({
	api: { chat: { send: vi.fn() }, users: { getMyCreditStatus: vi.fn().mockResolvedValue(null) } },
}));
vi.mock("@/components/templates/TemplateBrowserModal.vue", () => ({ default: {} }));
vi.mock("@/components/templates/ParameterModal.vue", () => ({ default: {} }));

import ChatView from "../ChatView.vue";
import ContextRail from "@/components/chat/ContextRail.vue";
import { useChatStore } from "@/stores/chatStore";

// A Stop or a dropped stream leaves the call `running` in the message.
const LEFT_RUNNING = { type: "tool_call", id: "r1", tool_name: "list_documents", input: { doctype: "Item" }, status: "running" };

async function railLabel(isStreaming, { resuming = false } = {}) {
	// Set while the resume an answered card started has not landed yet.
	useChatStore().isSubmittingInterrupts = resuming;
	useChatStore().messages = [{ id: "a1", role: "assistant", isStreaming, blocks: [LEFT_RUNNING] }];
	const wrapper = shallowMount(ChatView);
	await nextTick();
	await wrapper.find("button.rail-tab").trigger("click");
	return wrapper.findComponent(ContextRail).props("artifacts").activity[0].label;
}

describe("ChatView step wording on the context rail", () => {
	beforeEach(() => {
		setActivePinia(createPinia());
	});

	it("says a step is happening only while its turn is in flight", async () => {
		expect(await railLabel(true)).toBe("Looking up Item");
		expect(await railLabel(false)).toBe("Looked up Item");
	});

	it("counts a turn waiting on its resume as in flight", async () => {
		expect(await railLabel(false, { resuming: true })).toBe("Looking up Item");
	});
});
