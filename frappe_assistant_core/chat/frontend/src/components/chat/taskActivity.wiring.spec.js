import { mount, shallowMount } from "@vue/test-utils";
import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";
import { setActivePinia, createPinia } from "pinia";

vi.mock("@/api/client", () => ({
	api: {
		feedback: { pulseState: vi.fn().mockResolvedValue({ due: false }) },
		documents: {},
		users: { getMyCreditStatus: vi.fn().mockResolvedValue(null) },
	},
}));

import { ensureHljs } from "@/utils/markdown.js";
import ChatInterface from "./ChatInterface.vue";
import ChatStagePicker from "./ChatStagePicker.vue";
import MessageBubble from "./MessageBubble.vue";

const delegated = (extra) => ({
	role: "assistant",
	blocks: [
		{
			type: "tool_call",
			id: "d1",
			tool_name: "delegate",
			isInternal: true,
			status: "running",
			input: { tasks: [{ task_id: "t-1" }] },
		},
		{ type: "plan", id: "p1", tasks: [{ id: "t-1", title: "Orders", status: "running", helper: true }] },
	],
	...extra,
});
const ACTIVITY = { "t-1": "Reading Sales Order list…" };

describe("helpers' live activity reaches their rows", () => {
	beforeEach(() => {
		setActivePinia(createPinia());
	});

	// A mounted bubble loads highlight.js on its own; let it land before the environment goes.
	afterAll(() => ensureHljs());

	it("passes a streaming message's taskActivity through to the row", () => {
		const w = mount(ChatInterface, {
			props: {
				messages: [delegated({ isStreaming: true })],
				isStreaming: true,
				taskActivity: ACTIVITY,
			},
		});
		expect(w.get(".helper-note").text()).toBe("Reading Sales Order list…");
	});

	it("hands an earlier message no activity", async () => {
		// A later turn reuses the task id of an earlier one, which waits on nothing.
		const w = mount(ChatInterface, {
			props: {
				messages: [delegated(), { role: "user", content: "again" }, delegated({ isStreaming: true })],
				isStreaming: true,
				taskActivity: ACTIVITY,
			},
			global: { stubs: { MessageBubble: true } },
		});
		const bubbles = w.findAllComponents(MessageBubble);
		expect(bubbles[2].props("taskActivity")).toEqual(ACTIVITY);
		expect(bubbles[0].props("taskActivity")).toEqual({});

		// The same object every time, so a new label does not redraw earlier messages.
		const before = bubbles[0].props("taskActivity");
		await w.setProps({ taskActivity: { "t-1": "Reading Item list…" } });
		expect(bubbles[0].props("taskActivity")).toBe(before);
	});

	it("goes from the stage picker to the chat", () => {
		const w = shallowMount(ChatStagePicker, {
			props: {
				registrationStatus: "ready",
				isUserSetupComplete: true,
				privacyConsentComplete: true,
				messages: [delegated()],
				taskActivity: ACTIVITY,
			},
		});
		expect(w.getComponent(ChatInterface).props("taskActivity")).toEqual(ACTIVITY);
	});
});
