import { describe, it, expect, beforeEach, vi } from "vitest";
import { setActivePinia, createPinia } from "pinia";
import { useChatStore } from "../chatStore";
import { useModelStore } from "../modelStore";
import { useUserStore } from "../userStore";

describe("chatStore.handleStreamError", () => {
	beforeEach(() => {
		setActivePinia(createPinia());
	});

	it.each(["MODEL_FAILED", "MODEL_TEMPORARILY_UNAVAILABLE"])("opens the model picker on %s", (code) => {
		const chatStore = useChatStore();
		const modelStore = useModelStore();
		chatStore.handleStreamError("Model X couldn't answer right now. Choose another model and send again.", code, {});
		expect(modelStore.pickerOpen).toBe(true);
	});

	it("re-reads the personal limit when the member's own limit refused the turn", () => {
		// The Desk widget then holds the next send instead of firing another refused turn.
		const chatStore = useChatStore();
		const load = vi.spyOn(useUserStore(), "loadMyCreditStatus").mockResolvedValue();
		chatStore.handleStreamError("Your individual credit limit has been reached.", "user_limit_reached", {});
		expect(load).toHaveBeenCalledTimes(1);
		expect(chatStore.errorCode).toBe("user_limit_reached");
	});

	it("leaves the picker closed for other errors", () => {
		const chatStore = useChatStore();
		const modelStore = useModelStore();
		chatStore.handleStreamError("Something went wrong", "LLM_UNAVAILABLE", {});
		expect(modelStore.pickerOpen).toBe(false);
	});

	it("stores the failure on the errored message so Report this outlives the banner", () => {
		const store = useChatStore();
		// production: a stream that errors after producing text leaves the streaming assistant bubble in place.
		store.messages.push({ role: "assistant", isStreaming: true, content: "partial", blocks: [] });
		store.handleStreamError("Model failed", "MODEL_FAILED", {});

		const last = store.messages[store.messages.length - 1];
		expect(last.lastError).toMatchObject({ code: "MODEL_FAILED", message: "Model failed" });
		expect(new Date(last.lastError.at).toISOString()).toBe(last.lastError.at);
	});

	it("stores the failure on the latest answer when none is streaming", () => {
		const store = useChatStore();
		// production: a failure can land after the bubble was finalised (e.g. a resume that errors).
		store.messages.push({ role: "assistant", isStreaming: false, content: "partial", blocks: [] });
		store.handleStreamError("Model failed", "MODEL_FAILED", {});
		expect(store.messages[store.messages.length - 1].lastError.code).toBe("MODEL_FAILED");
	});

	it("keeps and finalizes the partial message when blocks were streamed", () => {
		const store = useChatStore();
		store.messages.push({
			role: "assistant",
			isStreaming: true,
			content: "",
			blocks: [{ type: "text", id: "b1", content: "partial answer" }],
		});

		const payload = {
			blocks: [{ type: "text", id: "b1", content: "partial answer" }],
			partial_response: "partial answer",
		};
		store.handleStreamError("Something broke", "UPSTREAM_ERROR", payload);

		const lastMsg = store.messages[store.messages.length - 1];
		expect(lastMsg.isStreaming).toBe(false);
		expect(lastMsg.errored).toBe(true);
		expect(lastMsg.blocks).toEqual(
			expect.arrayContaining([expect.objectContaining({ id: "b1", content: "partial answer" })])
		);
		const marker = lastMsg.blocks.find((b) => b._errorMarker);
		expect(marker).toBeTruthy();
		expect(marker.content).toBe("\n\n_(Interrupted by an error)_");
		expect(marker.type).toBe("text");
	});

	it("keeps the message using partial_response when there were no prior blocks", () => {
		const store = useChatStore();
		store.messages.push({
			role: "assistant",
			isStreaming: true,
			content: "",
			blocks: [],
		});

		store.handleStreamError("Something broke", "UPSTREAM_ERROR", {
			blocks: [],
			partial_response: "here is what I had so far",
		});

		const lastMsg = store.messages[store.messages.length - 1];
		expect(lastMsg.isStreaming).toBe(false);
		expect(lastMsg.errored).toBe(true);
		expect(lastMsg.content).toBe("here is what I had so far");
		expect(lastMsg.blocks.some((b) => b._errorMarker)).toBe(true);
	});

	it("flips pending interaction blocks to aborted", () => {
		const store = useChatStore();
		store.messages.push({
			role: "assistant",
			isStreaming: true,
			content: "",
			blocks: [{ type: "interaction", id: "i1", status: "pending" }],
		});

		store.handleStreamError("Something broke", "UPSTREAM_ERROR", {
			blocks: [{ type: "interaction", id: "i1", status: "pending" }],
			partial_response: "",
		});

		const lastMsg = store.messages[store.messages.length - 1];
		const interaction = lastMsg.blocks.find((b) => b.type === "interaction");
		expect(interaction.status).toBe("aborted");
	});

	it("pops the message when there is no content and no blocks (empty turn)", () => {
		const store = useChatStore();
		store.messages.push({
			role: "assistant",
			isStreaming: true,
			content: "",
			blocks: [],
		});
		const lengthBefore = store.messages.length;

		store.handleStreamError("Something broke", "UPSTREAM_ERROR", {
			blocks: [],
			partial_response: "",
		});

		expect(store.messages.length).toBe(lengthBefore - 1);
	});

	it("leaves INTERRUPT_ALREADY_RESOLVED handling unchanged", () => {
		const store = useChatStore();
		store.messages.push({
			role: "assistant",
			isStreaming: true,
			content: "",
			blocks: [{ type: "interaction", id: "i1", status: "pending" }],
		});

		store.handleStreamError("Already resolved", "INTERRUPT_ALREADY_RESOLVED", {
			blocks: [],
			partial_response: "",
		});

		const lastMsg = store.messages[store.messages.length - 1];
		expect(lastMsg.aborted).toBe(true);
		expect(lastMsg.isStreaming).toBe(false);
		const interaction = lastMsg.blocks.find((b) => b.type === "interaction");
		expect(interaction.status).toBe("aborted");
		expect(interaction.result).toEqual({ message: "Already resolved" });
		expect(lastMsg.errored).toBeUndefined();
	});

	it("shows what an errored turn was charged", () => {
		const store = useChatStore();
		// production: AR billed the model calls a failed turn made and sent credits_used on stream_error.
		store.messages.push({
			role: "assistant",
			isStreaming: true,
			content: "",
			blocks: [{ type: "text", id: "b1", content: "partial" }],
		});
		store.handleStreamError("Something broke", "UPSTREAM_ERROR", { credits_used: 385.4 });

		const last = store.messages[store.messages.length - 1];
		expect(last.errored).toBe(true);
		expect(last.credits_used).toBe(385.4);
	});

	it("keeps a charged turn that produced nothing, so its cost stays visible", () => {
		const store = useChatStore();
		store.messages.push({ role: "assistant", isStreaming: true, content: "", blocks: [] });
		store.handleStreamError("Something broke", "UPSTREAM_ERROR", { credits_used: 12.5 });

		const last = store.messages[store.messages.length - 1];
		expect(last.role).toBe("assistant");
		expect(last.credits_used).toBe(12.5);
	});
});
