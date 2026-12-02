import { describe, it, expect, vi, beforeEach } from "vitest";
import { setActivePinia, createPinia } from "pinia";
import { mount } from "@vue/test-utils";
import { useChatStore } from "@/stores/chatStore";
import { api } from "@/api/client";
import InteractionCard from "@/components/chat/InteractionCard.vue";
import { frameFor } from "@/components/chat/interactions/approvalFrame";
import { toolDeclined } from "@/utils/toolResult";

vi.mock("@/api/client", () => ({
	api: { chat: { getMessages: vi.fn(), getLiveTurn: vi.fn() }, get: vi.fn() },
}));
vi.mock("frappe-ui", () => ({ call: vi.fn().mockResolvedValue({}) }));

/**
 * The server's block_builder keeps AR's connected-app keys only under interrupts[0].reason, so a
 * block that comes back through a completed turn, a reload or a live join has no top-level `app`,
 * `app_tool` or `ar_kind`. These blocks are shaped like that: built by hand with top-level keys,
 * they would pass whether or not the store path kept them.
 */
const reasonBlock = (id, reason, extra = {}) => ({
	type: "interaction",
	id,
	interactionType: reason.type,
	tool_name: id,
	input: extra.input || {},
	question: reason.question || reason.action || "",
	options: reason.options || [],
	status: "pending",
	interrupts: [{ id: `int-${id}`, reason }],
	...extra.card,
});

const toolCall = (id, status = "running") => ({ type: "tool_call", id, tool_name: id, status });

const emailCard = () =>
	reasonBlock(
		"gmail_send_email",
		{ type: "approval", action: "Send", app: "Gmail", app_tool: "send_email", required: ["to"] },
		{ input: { to: ["priya@example.com"], subject: "Hi" } },
	);

const confirmReason = {
	type: "single_select",
	question: "Send this to everyone?",
	options: ["Yes, send it", "No"],
	ar_kind: "app_confirmation",
	allow_label: "Yes, send it",
	deny_label: "No",
	app: "Gmail",
};
const confirmCard = (card = {}) => reasonBlock("gmail_confirm", confirmReason, { card });

const FRESH = { role: "assistant", message_id: "m-1", content: "", blocks: [] };

// Each path the SPA replaces its live blocks by, ending with `blocks` on the assistant row.
const PATHS = {
	"a completed turn": async (store, blocks) => {
		store.currentSessionId = "s1";
		store.isStreaming = true;
		store.messages = [{ ...FRESH, isStreaming: true }];
		store.completeStreaming("", { interrupted: true, blocks });
		return store.messages[0].blocks;
	},
	"a reload": async (store, blocks) => {
		api.chat.getMessages.mockResolvedValue([{ ...FRESH, content: "x", blocks }]);
		api.chat.getLiveTurn.mockResolvedValue(null);
		await store.loadMessages("s1");
		return store.messages[0].blocks;
	},
	"a live join": async (store, blocks) => {
		api.chat.getMessages.mockResolvedValue([{ ...FRESH }]);
		api.chat.getLiveTurn.mockResolvedValue({
			turn: "T1", seq: 1, message_id: "m-1", status: "streaming", text: "", blocks, active_thinking_id: null,
		});
		await store.loadMessages("s1");
		return store.messages[0].blocks;
	},
};

describe.each(Object.entries(PATHS))("app approval keys survive %s", (_name, run) => {
	let store;
	beforeEach(() => {
		setActivePinia(createPinia());
		store = useChatStore();
		vi.clearAllMocks();
	});

	it("keeps the app on the card's frame", async () => {
		const blocks = await run(store, [emailCard()]);
		const frame = frameFor(blocks[0]);

		expect(frame.app).toEqual({ name: "Gmail", logo: null });
		expect(frame.consequence).toContain("Gmail");
		expect(frame.kind).toBe("message");
	});

	it("app_icon survives completion and reload", async () => {
		const card = reasonBlock(
			"gmail_send_email",
			{ type: "approval", action: "Send", app: "Gmail", app_tool: "send_email", app_icon: "https://cdn.example.com/gmail.svg" },
			{ input: { to: ["priya@example.com"] } },
		);
		const blocks = await run(store, [card]);

		expect(frameFor(blocks[0]).app.logo).toBe("https://cdn.example.com/gmail.svg");
	});

	it("still renders an app confirmation as AppConfirmationCard", async () => {
		const blocks = await run(store, [confirmCard()]);
		const card = mount(InteractionCard, { props: { block: blocks[0] } });

		expect(card.find('[data-test="app-confirmation-allow"]').text()).toBe("Yes, send it");
		expect(card.find('[data-test="app-confirmation-note"]').text()).toBe("From Gmail, not FACO");
	});

	it("counts a declined app confirmation as declined, not failed", async () => {
		const blocks = await run(store, [
			toolCall("gmail_confirm", "error"),
			confirmCard({ status: "answered", userResponse: "No" }),
		]);

		expect(toolDeclined(blocks[0], blocks)).toBe(true);
	});
});
