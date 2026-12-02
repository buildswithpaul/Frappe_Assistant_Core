import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { defineComponent, h, nextTick } from "vue";

vi.mock("frappe-ui", () => ({ call: vi.fn().mockResolvedValue({}) }));
vi.mock("@/api/client", () => ({
	api: {
		chat: { getMessages: vi.fn(), getLiveTurn: vi.fn() },
		records: { preview: vi.fn().mockRejectedValue(new Error("not fetched")) },
		tools: {
			messagePreview: vi.fn(),
			currentCode: vi.fn().mockRejectedValue(new Error("not fetched")),
			fieldPlacement: vi.fn().mockRejectedValue(new Error("not fetched")),
			codeGoingLive: vi.fn().mockResolvedValue([]),
		},
	},
}));

import InteractionCard from "./InteractionCard.vue";
import { onComposerFocusRequest } from "@/composables/useComposerFocus";
import { GMAIL_SEND_FULL, appBlock } from "./interactions/preview/previews.testdata";

beforeEach(() => {
	setActivePinia(createPinia());
});

describe("InteractionCard", () => {
	// The composer registers itself the same way (InputArea.vue); the card reaches it only through this request.
	it("focuses the composer when a preview card's Change it in chat is pressed", async () => {
		const focus = vi.fn();
		mount(defineComponent({ setup: () => (onComposerFocusRequest(focus), () => h("div")) }));
		const block = { ...appBlock("Gmail", "send_message", GMAIL_SEND_FULL), type: "interaction", status: "pending", interactionType: "approval" };
		const card = mount(InteractionCard, { props: { block } });

		await card.find('[data-test="change-in-chat"]').trigger("click");
		await nextTick();
		expect(focus).toHaveBeenCalledTimes(1);
		expect(card.emitted("approve")).toBeUndefined();
		expect(card.emitted("reject")).toBeUndefined();
	});
});
