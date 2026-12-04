import { afterEach, describe, it, expect, vi } from "vitest";
import { ref } from "vue";
import { INTERNAL_TOOLS, createBlockHandlers } from "./blockHandlers";

describe("INTERNAL_TOOLS", () => {
	it("treats delegate as an internal orchestration tool", () => {
		expect(INTERNAL_TOOLS.has("delegate")).toBe(true);
	});
});

function makeHandlers(messagesArr) {
	return createBlockHandlers({
		messages: ref(messagesArr),
		isStreaming: ref(true),
		hasPendingInteraction: ref(false),
		activeThinkingBlockId: ref(null),
		activeToolCallId: ref(null),
		streamRequestId: ref("req-1"),
	});
}

describe("handleToolCallSteps", () => {
	// The socket events of one script call, as FAC relays the runtime's: start, steps, result.
	function scriptBlock(stepsEvent) {
		const msgs = [{ role: "assistant", isStreaming: true, blocks: [], _requestId: "req-1" }];
		const handlers = makeHandlers(msgs);
		handlers.handleToolCallStart({ tool_id: "tu-1", tool_name: "run_script", input: { code: "print(1)" } });
		handlers.handleToolCallSteps({ tool_id: "tu-1", ...stepsEvent });
		handlers.handleToolCallResult({ tool_id: "tu-1", tool_name: "run_script", status: "success", result: [{ text: "1" }] });
		return msgs[0].blocks.find((block) => block.id === "tu-1");
	}
	const steps = [{ tool_name: "list_documents", input: { doctype: "Customer" }, status: "success" }];

	it("keeps the calls a script made on its block, through the result that follows", () => {
		const block = scriptBlock({ steps, calls: 300 });

		expect(block.steps).toEqual(steps);
		expect(block.calls).toBe(300);
		expect(block.status).toBe("success");
	});

	it("ignores steps that are not a list, or that are for a call it does not have", () => {
		expect("steps" in scriptBlock({ steps: "none" })).toBe(false);
		expect("steps" in scriptBlock({ tool_id: "tu-other", steps })).toBe(false);
	});
});

describe("handleApprovalRequired", () => {
	const approvalEvent = (reason) => ({
		tool_id: "tu-9",
		tool_name: "gmail_send_message",
		input: { to: ["a@x.com"] },
		interrupts: [{ id: "i-9", reason: { type: "approval", ...reason } }],
	});

	it("keeps AR's app, app tool, required fields and kind on the card", () => {
		const msgs = [{ role: "assistant", isStreaming: true, blocks: [], _requestId: "req-1" }];
		makeHandlers(msgs).handleApprovalRequired(
			approvalEvent({ app: "Gmail", app_tool: "send_message", required: ["to"], ar_kind: "app_confirmation" }),
		);
		expect(msgs[0].blocks[0]).toMatchObject({
			app: "Gmail",
			app_tool: "send_message",
			required: ["to"],
			ar_kind: "app_confirmation",
		});
	});

	it("keeps the allow and deny labels AR sent, and null when it sent none", () => {
		const msgs = [{ role: "assistant", isStreaming: true, blocks: [], _requestId: "req-1" }];
		const handlers = makeHandlers(msgs);
		handlers.handleApprovalRequired(approvalEvent({ allow_label: "Autoriser une fois", deny_label: "Ne pas autoriser" }));
		expect(msgs[0].blocks[0]).toMatchObject({ allow_label: "Autoriser une fois", deny_label: "Ne pas autoriser" });

		const older = [{ role: "assistant", isStreaming: true, blocks: [], _requestId: "req-1" }];
		makeHandlers(older).handleApprovalRequired(approvalEvent({}));
		expect(older[0].blocks[0]).toMatchObject({ allow_label: null, deny_label: null });
	});

	it("keeps an https app icon on the card and drops any other scheme", () => {
		// AR sends app_icon in a connected app's approval reason; the server's stored block carries it at
		// the top level, so the live card is lifted to the same shape.
		const lift = (appIcon) => {
			const msgs = [{ role: "assistant", isStreaming: true, blocks: [], _requestId: "req-1" }];
			makeHandlers(msgs).handleApprovalRequired(approvalEvent({ app: "Gmail", app_icon: appIcon }));
			return msgs[0].blocks[0].app_icon;
		};
		expect(lift("https://cdn.example.com/gmail.svg")).toBe("https://cdn.example.com/gmail.svg");
		expect(lift("http://cdn.example.com/gmail.svg")).toBeNull();
		expect(lift("javascript:alert(1)")).toBeNull();
		expect(lift(undefined)).toBeNull();
	});

	it("leaves them empty when an older AR sends none", () => {
		const msgs = [{ role: "assistant", isStreaming: true, blocks: [], _requestId: "req-1" }];
		makeHandlers(msgs).handleApprovalRequired(approvalEvent({}));
		expect(msgs[0].blocks[0]).toMatchObject({ app: null, app_tool: null, required: [], ar_kind: null });
	});
});

describe("handleWorkflowCreatedEvent", () => {
	it("appends a workflow_created block to the streaming assistant message", () => {
		const msgs = [{ role: "assistant", isStreaming: true, blocks: [], _requestId: "req-1" }];
		const handlers = makeHandlers(msgs);
		handlers.handleWorkflowCreatedEvent({
			workflow_name: "A",
			docname: "WF-1",
			link: "/copilot/agents/WF-1",
			status: "Draft",
			action: "created",
		});
		const last = msgs[0].blocks[msgs[0].blocks.length - 1];
		expect(last).toMatchObject({
			type: "workflow_created",
			workflow_name: "A",
			docname: "WF-1",
			link: "/copilot/agents/WF-1",
			status: "Draft",
			action: "created",
		});
		expect(last.id).toBeTruthy();
	});

	it("ignores an event with no docname", () => {
		const msgs = [{ role: "assistant", isStreaming: true, blocks: [], _requestId: "req-1" }];
		makeHandlers(msgs).handleWorkflowCreatedEvent({ workflow_name: "X" });
		expect(msgs[0].blocks).toHaveLength(0);
	});
});

describe("handleChangesMadeEvent", () => {
	const note = (name) => ({ doctype: "Note", name, action: "create", undo: "delete" });
	const streaming = () => [{ role: "assistant", message_id: "m1", isStreaming: true, blocks: [], _requestId: "req-1" }];

	it("adds one changes_made block to the streaming message", () => {
		const msgs = streaming();
		makeHandlers(msgs).handleChangesMadeEvent({ session_id: "s1", message_id: "m1", changes: [note("N-1")] });
		expect(msgs[0].blocks).toHaveLength(1);
		expect(msgs[0].blocks[0]).toMatchObject({
			type: "changes_made",
			changes: [{ doctype: "Note", name: "N-1", action: "create", undo: "delete", undone: false }],
		});
		expect(msgs[0].blocks[0].id).toBeTruthy();
	});

	it("joins later changes to the same block without repeating one", () => {
		const msgs = streaming();
		const handlers = makeHandlers(msgs);
		handlers.handleChangesMadeEvent({ message_id: "m1", changes: [note("N-1")] });
		msgs[0].blocks[0].changes[0].undone = true;
		handlers.handleChangesMadeEvent({ message_id: "m1", changes: [note("N-1"), note("N-2")] });
		expect(msgs[0].blocks).toHaveLength(1);
		expect(msgs[0].blocks[0].changes.map((c) => [c.name, c.undone])).toEqual([
			["N-1", true],
			["N-2", false],
		]);
	});

	it("ignores an event with no usable change", () => {
		const msgs = streaming();
		makeHandlers(msgs).handleChangesMadeEvent({ message_id: "m1", changes: [{ doctype: "Note" }, "x"] });
		expect(msgs[0].blocks).toHaveLength(0);
	});
});

describe("getOrCreateStreamingMessage with a trailing queued bubble", () => {
	it("re-uses the streaming assistant message instead of spawning a phantom bubble", () => {
		const msgs = [
			{ role: "assistant", isStreaming: true, blocks: [], _requestId: "req-1" },
			{ role: "user", content: "queued text", queued: true, _queueId: "q1" },
		];
		const handlers = makeHandlers(msgs);
		handlers.handleWorkflowCreatedEvent({ workflow_name: "A", docname: "WF-1" });

		expect(msgs).toHaveLength(2);
		expect(msgs.filter((m) => m.role === "assistant")).toHaveLength(1);
		expect(msgs[0].blocks.some((b) => b.type === "workflow_created")).toBe(true);
	});
});

describe("recordInteractionDecision with don't-ask-again", () => {
	const card = (id, tool, extra = {}) => ({
		type: "interaction",
		id,
		interactionType: "approval",
		tool_name: tool,
		status: "pending",
		interrupts: [{ id: `i-${id}`, reason: { type: "approval", tool } }],
		...extra,
	});
	const turn = (...blocks) => [{ role: "assistant", isStreaming: true, _requestId: "req-1", blocks }];

	it("settles every pending card for the same tool", () => {
		const msgs = turn(card("a", "create_document"), card("b", "create_document"));
		const batch = makeHandlers(msgs).recordInteractionDecision("a", "trusted", "trust", "trust");
		expect(batch.responses).toEqual([
			{ interruptId: "i-a", response: "trust" },
			{ interruptId: "i-b", response: "trust" },
		]);
		expect(msgs[0].blocks[1].decision.resolution).toBe("trusted");
	});

	it("leaves cards for other tools waiting for their own answer", () => {
		const msgs = turn(card("a", "create_document"), card("c", "send_email"));
		const batch = makeHandlers(msgs).recordInteractionDecision("a", "trusted", "trust", "trust");
		expect(batch).toBeNull();
		expect(msgs[0].blocks[1].decision).toBeUndefined();
	});

	it("does not spread a one-time approval", () => {
		const msgs = turn(card("a", "create_document"), card("b", "create_document"));
		const batch = makeHandlers(msgs).recordInteractionDecision("a", "approved", "approve", "approve");
		expect(batch).toBeNull();
		expect(msgs[0].blocks[1].decision).toBeUndefined();
	});

	it("never settles a customisation card by trust given on another card", () => {
		const risky = (id, tool) =>
			card(id, tool, { interrupts: [{ id: `i-${id}`, reason: { type: "approval", risk: "customisation" } }] });
		const msgs = turn(card("a", "create_document"), risky("b", "create_document"), card("c", "create_document"));
		const handlers = makeHandlers(msgs);
		handlers.recordInteractionDecision("a", "trusted", "trust", "trust");
		expect(msgs[0].blocks[1].decision).toBeUndefined();
		expect(msgs[0].blocks[2].decision.resolution).toBe("trusted");
	});

	it("never settles an R3 card by trust given on another card", () => {
		const r3 = card("b", "delete_document", {
			interrupts: [{ id: "i-b", reason: { type: "approval", level: "R3" } }],
		});
		const msgs = turn(card("a", "delete_document"), r3);
		const batch = makeHandlers(msgs).recordInteractionDecision("a", "trusted", "trust", "trust");
		expect(batch).toBeNull();
		expect(msgs[0].blocks[1].decision).toBeUndefined();
	});

	it("keeps a decision the user already made on another card", () => {
		const msgs = turn(card("a", "create_document"), card("b", "create_document"));
		const handlers = makeHandlers(msgs);
		handlers.recordInteractionDecision("b", "rejected", "rejected", "rejected");
		const batch = handlers.recordInteractionDecision("a", "trusted", "trust", "trust");
		expect(batch.responses).toEqual([
			{ interruptId: "i-a", response: "trust" },
			{ interruptId: "i-b", response: "rejected" },
		]);
	});
});

describe("handleToolCancelled", () => {
	afterEach(() => vi.unstubAllGlobals());

	it("words a cancel that carries no message through the page's translator", () => {
		// Production: the page defines window.__ when a translation dictionary is loaded.
		vi.stubGlobal("__", (text) => `«${text}»`);
		const msgs = [{ role: "assistant", isStreaming: true, blocks: [], _requestId: "req-1" }];
		const handlers = makeHandlers(msgs);
		handlers.handleToolCallStart({ tool_id: "tu-1", tool_name: "run_script", input: {} });
		handlers.handleToolCancelled({ tool_id: "tu-1" });
		expect(msgs[0].blocks.find((b) => b.id === "tu-1").result.message).toBe("«Tool execution was cancelled»");
	});
});
