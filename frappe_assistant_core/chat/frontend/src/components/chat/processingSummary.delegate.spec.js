import { describe, it, expect } from "vitest";
import { mount } from "@vue/test-utils";
import { processingSummary, processingStatus } from "./processingSummary";
import ProcessingCard from "./ProcessingCard.vue";

// The shapes AR's delegate tool really produces: `tasks` in the input (a JSON
// string when the model double-encodes it), and a result with one
// "## <id> · <title> — <status>" section per task, or "## <id> — not run: …"
// for a task it rejected (delegation_batch._format_result / _validate).
const TASKS = [
	{ task_id: "t-1", instructions: "A" },
	{ task_id: "t-2", instructions: "B" },
	{ task_id: "t-3", instructions: "C" },
	{ task_id: "t-4", instructions: "D" },
];
const delegate = (extra) => ({
	type: "tool_call",
	id: "d1",
	tool_name: "delegate",
	isInternal: true,
	status: "success",
	input: { tasks: TASKS },
	...extra,
});
const section = (id, status) => `## ${id} · Task ${id} — ${status}\nfindings`;
const allDone = TASKS.map((t) => section(t.task_id, "done")).join("\n\n");
const noneRan = TASKS.map((t) => `## ${t.task_id} — not run: no open plan task with this id.`).join("\n\n");

describe("processingSummary for delegation", () => {
	it("counts the subtasks of a call, not the calls", () => {
		expect(processingSummary([delegate({ result: allDone })], false)).toBe("4 helpers finished");
	});

	it("reads tasks sent as a JSON string", () => {
		const block = delegate({ input: { tasks: JSON.stringify(TASKS) }, result: allDone });
		expect(processingSummary([block], false)).toBe("4 helpers finished");
	});

	it("says how many ran when some did not", () => {
		const result = [
			section("t-1", "done"),
			section("t-2", "done"),
			"## t-3 · Task t-3 — failed: Timed out. Handle it yourself.",
			"## t-4 · Task t-4 — skipped: Stopped. Handle it yourself.",
		].join("\n\n");
		expect(processingSummary([delegate({ result })], false)).toBe("2 of 4 helpers finished");
	});

	it("does not claim delegation when the call ran no subtask", () => {
		expect(processingSummary([delegate({ result: noneRan })], false)).toBe("No helper finished");
		expect(processingStatus([delegate({ result: noneRan })], false)).toBe("error");
	});

	it("reads the Strands list form of a result", () => {
		const block = delegate({ result: [{ text: noneRan }] });
		expect(processingSummary([block], false)).toBe("No helper finished");
	});

	it("says the helpers stopped when the turn ended with it still running", () => {
		const block = delegate({ status: "running", result: null });
		expect(processingSummary([block], false)).toBe("Helpers stopped");
		expect(processingStatus([block], false)).toBe("stopped");
	});

	it("keeps a delegate on a paused turn in flight, not stopped", () => {
		const block = delegate({ status: "running", result: null });
		expect(processingSummary([block], false, true)).toBe("Helpers working");
		expect(processingStatus([block], false, true)).toBe("running");
	});

	// No result text yet (a hydrated block whose result was not kept): the
	// count is known, the outcome is not, so no checkmark.
	it("stays neutral about a call whose result it has not got", () => {
		expect(processingSummary([delegate({ result: null })], false)).toBe("Handed to 4 helpers");
		expect(processingStatus([delegate({ result: null })], false)).toBe("neutral");
	});
});

// AR answers some delegate calls with plain text and status success
// (delegation_batch.BATCH_ALREADY_RUNNING, run_batch's "Nothing to delegate.",
// delegation.TASKS_NOT_A_LIST). Readable text without task sections ran nothing.
const BATCH_ALREADY_RUNNING =
	"A delegate batch is already running for this turn; put all independent tasks in ONE " +
	"delegate call and wait for its result.";
const TASKS_NOT_A_LIST =
	'Nothing delegated: tasks must be a list of {"task_id": "<plan task id>", ' +
	'"instructions": "<full description>"} objects.';

describe("processingSummary for delegate calls AR turned away", () => {
	it("adds nothing for a concurrent call AR refused", () => {
		const blocks = [
			delegate({ result: allDone }),
			delegate({ id: "d2", result: BATCH_ALREADY_RUNNING }),
		];
		expect(processingSummary(blocks, false)).toBe("4 helpers finished");
		expect(processingStatus(blocks, false)).toBe("complete");
	});

	it("counts a call with nothing to delegate as none run", () => {
		const block = delegate({ result: "Nothing to delegate." });
		expect(processingSummary([block], false)).toBe("No helper finished");
		expect(processingStatus([block], false)).toBe("error");
	});

	it("does not invent a subtask for tasks it cannot read", () => {
		const block = delegate({ input: { tasks: "not json" }, result: TASKS_NOT_A_LIST });
		expect(processingSummary([block], false)).toBe("No helper ran");
		expect(processingStatus([block], false)).toBe("error");
	});

	// truncate_result_for_emit caps the live socket copy; the persisted block
	// keeps the full result, which the stream_complete snapshot brings.
	it("stays neutral about a result cut short on the socket", () => {
		const listCut = delegate({ result: { _truncated: true, preview: "[{\"text\": \"## t-1", _note: "full result available on reload" } });
		const textCut = delegate({ result: `${section("t-1", "done")}\n\n…[truncated — full result available on reload]` });
		for (const block of [listCut, textCut]) {
			expect(processingSummary([block], false)).toBe("Handed to 4 helpers");
			expect(processingStatus([block], false)).toBe("neutral");
		}
	});
});

// The plan block sits in the turn's blocks, not in the card's.
describe("delegation read with the turn's plan", () => {
	const two = { tasks: TASKS.slice(0, 2) };
	const helper = (id, status) => ({ id, title: `Task ${id}`, status, note: null, helper: true });
	const turn = (block, ...rows) => [block, { type: "plan", id: "p1", tasks: rows }];

	it("counts finished helpers in the live header", () => {
		const block = delegate({ status: "running", input: two, result: null });
		const blocks = turn(block, helper("t-1", "done"), helper("t-2", "running"));
		expect(processingSummary([block], true, true, true, blocks)).toBe("Helpers working · 1 of 2 done");
	});

	// streamManager.finalizeRunningBlocks marks a timed out call "error": the icon follows the
	// same reading as the text, not the call's own status.
	it.each([
		["done", "2 helpers finished", "complete"],
		["running", "Handed to 2 helpers", "neutral"],
	])("agrees in text and icon on an errored call with a %s helper", (second, text, status) => {
		const block = delegate({ status: "error", input: two, result: { message: "Timed out waiting for a response." } });
		const blocks = turn(block, helper("t-1", "done"), helper("t-2", second));
		expect(processingSummary([block], false, false, false, blocks)).toBe(text);
		expect(processingStatus([block], false, false, blocks)).toBe(status);
	});

	it("still reports a failed tool beside finished helpers", () => {
		const tool = { type: "tool_call", id: "t9", tool_name: "create_document", status: "error", result: { error: "Name taken" } };
		const blocks = [delegate({ result: allDone }), tool];
		expect(processingSummary(blocks, false)).toBe("4 helpers finished · Create Document (1 failed: Name taken)");
		expect(processingStatus(blocks, false)).toBe("error");
	});
});

describe("ProcessingCard header for delegation", () => {
	const header = (blocks) =>
		mount(ProcessingCard, { props: { blocks, isStreaming: false, messageIndex: 0 } }).find(
			".processing-status-icon"
		);

	it("shows no checkmark for a call that ran no subtask", () => {
		expect(header([delegate({ result: noneRan })]).classes()).toContain("status-error");
	});

	it("shows a stopped icon for a delegate the turn left running", () => {
		expect(header([delegate({ status: "running", result: null })]).classes()).toContain("status-stopped");
	});

	it("shows a waiting clock for a delegate on a paused turn", () => {
		const card = mount(ProcessingCard, {
			props: { blocks: [delegate({ status: "running", result: null })], waitingOn: "approval", messageIndex: 0 },
		});
		expect(card.find(".processing-status-icon").classes()).toContain("status-waiting");
	});

	it("shows a stopped icon for any tool the ended turn left running", () => {
		const tool = { type: "tool_call", id: "t1", tool_name: "list_documents", status: "running" };
		expect(header([tool]).classes()).toContain("status-stopped");
	});

	it("keeps the checkmark when every subtask ran", () => {
		expect(header([delegate({ result: allDone })]).classes()).toContain("status-complete");
	});
});
