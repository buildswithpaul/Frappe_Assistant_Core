import { describe, it, expect } from "vitest";
import { processingSummary, processingStatus } from "./processingSummary";

// The shape AR's delegate tool produces: one task in, one "— done" section out.
const runningDelegate = {
	type: "tool_call",
	tool_name: "delegate",
	isInternal: true,
	status: "running",
	input: { tasks: [{ task_id: "t-1", instructions: "Look it up" }] },
};
const finishedDelegate = {
	...runningDelegate,
	status: "success",
	result: "## t-1 · Look it up — done\nfindings",
};
const secondDelegate = {
	...finishedDelegate,
	input: { tasks: [{ task_id: "t-2", instructions: "Count it" }] },
	result: "## t-2 · Count it — done\nfindings",
};

describe("processingSummary — live", () => {
	it("shows clear activity while a delegate subtask runs", () => {
		expect(processingSummary([runningDelegate], true)).toBe("Helper working");
	});

	it("falls back to Preparing... for other internal tools", () => {
		const block = { type: "tool_call", tool_name: "get_skill", isInternal: true, status: "running" };
		expect(processingSummary([block], true)).toBe("Preparing...");
	});

	it("names external tools while running", () => {
		const block = { type: "tool_call", tool_name: "search_link", status: "running" };
		expect(processingSummary([block], true)).toBe("Using Search Link");
	});
});

describe("processingSummary — completed", () => {
	it("reads a finished delegate as deliberate activity", () => {
		const block = finishedDelegate;
		expect(processingSummary([block], false)).toBe("1 helper finished");
	});

	it("pluralizes multiple delegated subtasks", () => {
		const blocks = [finishedDelegate, secondDelegate];
		expect(processingSummary(blocks, false)).toBe("2 helpers finished");
	});

	it("claims no outcome for a delegate that errored", () => {
		const blocks = [
			finishedDelegate,
			{ ...secondDelegate, status: "error", result: null },
		];
		// The errored call may have run its subtask all the same.
		expect(processingSummary(blocks, false)).toBe("Handed to 2 helpers");
		expect(processingStatus(blocks, false)).toBe("neutral");
	});

	it("names the helpers and then the model's own step", () => {
		const blocks = [
			finishedDelegate,
			{ type: "tool_call", tool_name: "search_link", isInternal: false, status: "success" },
		];
		expect(processingSummary(blocks, false)).toBe("1 helper finished · Used Search Link");
	});

	it("does not call a card stopped for a delegate whose helpers have all finished", () => {
		const row = { id: "t-1", title: "Look it up", status: "done", note: null, helper: true };
		const turn = [runningDelegate, { type: "plan", id: "p1", tasks: [row] }];
		expect(processingSummary([runningDelegate], false, false, false, turn)).toBe("1 helper finished");
		expect(processingStatus([runningDelegate], false, false, turn)).toBe("complete");
	});

	it("keeps get_skill phrasing untouched", () => {
		const block = { type: "tool_call", tool_name: "get_skill", isInternal: true, status: "success" };
		expect(processingSummary([block], false)).toBe("Loaded skill documentation");
	});
});

describe("processingSummary — thinking", () => {
	const thinking = { type: "thinking", content: "Working it out…" };
	const getSkill = {
		type: "tool_call",
		tool_name: "get_skill",
		isInternal: true,
		status: "success",
	};

	it("does not let one internal get_skill hide that the model thought", () => {
		// The live gpt-5.x shape with Thinking on: thinking, an internal
		// get_skill, more thinking, then text. This read "Loaded skill
		// documentation", so the toggle's only visible payoff was invisible
		// unless the card was expanded.
		const blocks = [thinking, getSkill, thinking, { type: "text", content: "Done." }];
		expect(processingSummary(blocks, false)).toBe("Thought about the request");
	});

	it("outranks the generic internal-prep label too", () => {
		const blocks = [
			thinking,
			{ type: "tool_call", tool_name: "recall", isInternal: true, status: "success" },
			getSkill,
		];
		expect(processingSummary(blocks, false)).toBe("Thought about the request");
	});

	it("still lets external tools win — they are the substantive work", () => {
		const blocks = [
			thinking,
			{ type: "tool_call", tool_name: "search_link", isInternal: false, status: "success" },
		];
		expect(processingSummary(blocks, false)).toBe("Used Search Link");
	});

	it("still lets delegation win — it names work worth seeing", () => {
		const blocks = [thinking, finishedDelegate];
		expect(processingSummary(blocks, false)).toBe("1 helper finished");
	});

	it("leaves the internal-prep labels alone when no thinking happened", () => {
		expect(processingSummary([getSkill], false)).toBe("Loaded skill documentation");
	});
});

describe("processingSummary with failed steps", () => {
	const create = (extra) => ({ type: "tool_call", id: "c", tool_name: "create_document", input: {}, ...extra });

	it("collapsed header carries the first failed step's reason", () => {
		const block = create({ status: "error", result: { success: false, error: "Server scripts are disabled. Ask an admin." } });
		expect(processingSummary([block], false)).toBe("Create Document (1 failed: Server scripts are disabled.)");
	});

	it("counts a failure payload on a step marked successful, and keeps the bare count without a reason", () => {
		expect(processingSummary([create({ status: "success", result: { success: false, error: "Name taken" } })], false)).toBe(
			"Create Document (1 failed: Name taken)",
		);
		expect(processingSummary([create({ status: "error", result: '{"su' })], false)).toBe("Create Document (1 failed)");
	});

	it("shortens a long reason", () => {
		const text = processingSummary([create({ status: "error", result: { error: "x".repeat(200) } })], false);
		expect(text.length).toBeLessThan(120);
		expect(text).toContain("…");
	});
});

describe("processingSummary with declined steps", () => {
	const tool = (id, extra) => ({ type: "tool_call", id, tool_name: "create_document", input: {}, status: "error", result: { success: false, error: "Rejected by user" }, ...extra });
	// The person clicks Reject: recordInteractionDecision sets block.decision on the card whose id is the tool's id.
	const rejected = (id) => ({ type: "interaction", id, interactionType: "approval", status: "rejected", decision: { resolution: "rejected" } });
	const failedTool = tool("t2", { result: { success: false, error: "Name taken" } });

	it("test_rejected_is_declined_not_failed", () => {
		const blocks = [tool("t1"), rejected("t1")];
		expect(processingSummary(blocks, false)).toBe("Create Document (1 declined)");
		expect(processingStatus(blocks, false)).toBe("complete");
	});

	it("test_failed_and_declined_counted_apart", () => {
		const blocks = [tool("t1"), rejected("t1"), failedTool];
		expect(processingSummary(blocks, false)).toBe("2 steps (1 failed, 1 declined: Name taken)");
		expect(processingStatus(blocks, false)).toBe("error");
		expect(processingSummary([failedTool], false)).toBe("Create Document (1 failed: Name taken)");
	});

	it("counts an app's own refused confirmation as declined, not an allowed one", () => {
		// AR relays the app's confirmation as a question card; a click sends back one of its two labels.
		const card = (response) => ({
			type: "interaction", id: "t1", interactionType: "single_select", ar_kind: "app_confirmation",
			allow_label: "Allow once", deny_label: "Don't allow", status: "answered", decision: { resolution: "answered", response },
		});
		const denied = tool("t1", { result: [{ text: "The user chose not to allow this in Tally; nothing was done." }] });
		expect(processingSummary([denied, card("Don't allow")], false)).toBe("Create Document (1 declined)");
		expect(processingSummary([denied, card("Allow once")], false)).toBe(
			"Create Document (1 failed: The user chose not to allow this in Tally; nothing was done.)",
		);
	});
});

describe("processingSummary — the current step", () => {
	const list = { type: "tool_call", tool_name: "list_documents", input: { doctype: "Item" }, status: "running" };
	const done = { ...list, status: "success" };

	it("shows the current step while collapsed and only 'Working' while open", () => {
		expect(processingSummary([list], true, true, false)).toBe("Looking up Item");
		expect(processingSummary([list], true, true, true)).toBe("Working");
	});

	it("counts steps once there is more than one, even of the same tool", () => {
		expect(processingSummary([done], false)).toBe("Looked up Item");
		expect(processingSummary([done, done], false)).toBe("2 steps");
	});

	it("never says a step is happening on a turn that has ended", () => {
		expect(processingSummary([list], false, false, true)).toBe("Looked up Item");
	});

	it("says Working only on the card that is still working", () => {
		expect(processingSummary([done], true, true, true)).toBe("Looked up Item");
	});

	// Two calls in parallel: the second returns first, so the running one is not the last block.
	it("names the step still running, wherever it is", () => {
		const quick = { type: "tool_call", tool_name: "list_documents", input: { doctype: "Customer" }, status: "success" };
		expect(processingSummary([list, quick], true, true, false)).toBe("Looking up Item");
	});

	it("says it is thinking while the thought streams into a collapsed card", () => {
		const thought = { type: "thinking", content: "Weighing it up", isStreaming: true };
		expect(processingSummary([done, thought], true)).toBe("Thinking...");
	});

	// With Thinking on, an open card holds the finished thought and then the running delegate.
	it("names the delegation even while its card is open", () => {
		const thought = { type: "thinking", content: "Splitting it up" };
		expect(processingSummary([thought, runningDelegate], true, true, true)).toBe("Helper working");
	});

	// Two gated calls decided together: the resume streams with both still `running`, and the
	// rejected one, started last, never runs.
	it("names the call that really runs, not a rejected one after it", () => {
		const gated = (id, tool_name) => ({ type: "tool_call", id, tool_name, input: {}, status: "running" });
		const card = (id, status) => ({ type: "interaction", id, interactionType: "approval", status, decision: { resolution: status } });
		const blocks = [gated("a", "run_script"), gated("b", "send_email"), card("a", "approved"), card("b", "rejected")];

		expect(processingSummary(blocks, true)).toBe("Running a script");
	});

	// The same parallel shape, with the delegation started first.
	it("still names the delegation when a call beside it returns first", () => {
		expect(processingSummary([runningDelegate, done], true)).toBe("Helper working");
	});
});
