import { describe, it, expect } from "vitest";
import { describeDelegation, helperRows } from "./delegationOutcome";

// The shapes FAC receives from AR: the delegate call, a result of one section per task sent as a
// list of text items, and the plan block, where a row marked `helper: true` is not one the model
// marked itself.
const tasks = [
	{ task_id: "t-1", instructions: "A" },
	{ task_id: "t-2", instructions: "B" },
	{ task_id: "t-3", instructions: "C" },
];
const call = (extra) => ({
	type: "tool_call",
	id: "d1",
	tool_name: "delegate",
	isInternal: true,
	status: "success",
	input: { tasks },
	...extra,
});
const plan = (rows) => ({ type: "plan", id: "p1", tasks: rows });
const text = (value) => [{ text: value }];

const TITLES = { "t-1": "Invoices", "t-2": "Orders", "t-3": "Stock" };
const row = (id, status, extra) => ({ id, title: TITLES[id], status, note: null, ...extra });
const helper = (id, status, extra) => row(id, status, { helper: true, ...extra });

const section = (id, status = "done", title = TITLES[id]) => `## ${id} · ${title} — ${status}`;
const done = (id, findings = "findings") => `${section(id)}\n${findings}`;
const failed = (id) => `${section(id, "failed: Timed out")}. Handle it yourself.`;
const notRun = (id, reason = "no open plan task with this id.") => `## ${id} — not run: ${reason}`;
const join = (...sections) => sections.join("\n\n");
const allDone = join(done("t-1"), done("t-2"), done("t-3"));
const REFUSED =
	"A delegate batch is already running for this turn; put all independent tasks in ONE " +
	"delegate call and wait for its result.";

const rowsOf = (calls, planRows = [], live = false) =>
	helperRows(calls, [...calls, ...(planRows.length ? [plan(planRows)] : [])], live);
const headerOf = (calls, planRows = [], live = false) =>
	describeDelegation(calls, [...calls, ...(planRows.length ? [plan(planRows)] : [])], live);
const statuses = (rows) => rows.map((r) => r.status);
const oneTask = (extra) => call({ input: { tasks: [tasks[0]] }, ...extra });

describe("helper rows while the call runs", () => {
	const running = call({ status: "running", result: null });
	const planRows = [
		helper("t-1", "done", { duration_ms: 8000 }),
		helper("t-2", "running"),
		row("t-3", "pending"),
	];

	it("reads running and queued rows while the call runs", () => {
		const rows = rowsOf([running], planRows, true);
		expect(statuses(rows)).toEqual(["done", "running", "queued"]);
		expect(rows.map((r) => r.title)).toEqual(["Invoices", "Orders", "Stock"]);
		expect(rows[0].durationMs).toBe(8000);
		expect(headerOf([running], planRows, true)).toEqual({
			text: "Helpers working · 1 of 3 done",
			status: "running",
		});
	});

	it("does not take a row the model marked running for a helper's", () => {
		expect(statuses(rowsOf([running], [row("t-1", "running")], true))[0]).toBe("queued");
	});

	it("says no count before any helper has finished", () => {
		expect(headerOf([running], [helper("t-1", "running")], true).text).toBe("Helpers working");
	});

	it("stops open rows once the turn has ended", () => {
		expect(statuses(rowsOf([running], planRows, false))).toEqual(["done", "stopped", "stopped"]);
		expect(headerOf([running], planRows, false)).toEqual({ text: "Helpers stopped", status: "stopped" });
	});

	it("uses the finished wording once no row is open", () => {
		const finished = ["t-1", "t-2", "t-3"].map((id) => helper(id, "done"));
		expect(headerOf([running], finished, true)).toEqual({ text: "3 helpers finished", status: "complete" });
	});
});

describe("helper rows from the result", () => {
	it("keeps a helper's own headings inside its findings", () => {
		const result = text("## t-1 · Invoices — done\nTop line\n## Summary — done\nmore\n\n## t-2 · Orders — done\nx");
		const rows = rowsOf([call({ input: { tasks: tasks.slice(0, 2) }, result })]);
		expect(rows).toHaveLength(2);
		expect(rows[0].findings).toBe("Top line\n## Summary — done\nmore");
		expect(rows[1].findings).toBe("x");
	});

	it("does not end a helper's findings at a line naming another task", () => {
		const result = text(join(done("t-1", "Top\n## t-2 — compare\nmore"), done("t-2", "orders")));
		const rows = rowsOf([call({ input: { tasks: tasks.slice(0, 2) }, result })]);
		expect(statuses(rows)).toEqual(["done", "done"]);
		expect(rows.map((r) => r.findings)).toEqual(["Top\n## t-2 — compare\nmore", "orders"]);
	});

	it("keeps the findings when a helper echoes its own heading", () => {
		const result = text(done("t-1", "## t-1 — Result\nall good"));
		expect(rowsOf([oneTask({ result })])[0].findings).toBe("## t-1 — Result\nall good");
	});

	it("reads a handed back task as failed though its text ends in done", () => {
		const result = text("## t-1 · A — Handed back. Not all of it is — done");
		expect(rowsOf([oneTask({ result })])[0]).toMatchObject({ title: "A", status: "failed" });
	});

	// A title may arrive with a line break inside it, and its heading then runs over two lines.
	it("reads a title that holds a line break", () => {
		const title = "Sales\nNorth";
		const result = text(join(done("t-1"), `## t-2 · ${title} — done\nnorth`));
		const calls = [call({ input: { tasks: tasks.slice(0, 2) }, result })];
		const rows = rowsOf(calls, [helper("t-2", "done", { title, duration_ms: 7000 })]);
		expect(rows[0].findings).toBe("findings");
		expect(rows[1]).toMatchObject({ title, status: "done", findings: "north", durationMs: 7000 });
	});

	// Only a title the plan holds may run over lines, so a status in the findings is never taken.
	it("takes no status from the findings under a heading without one", () => {
		const calls = [oneTask({ result: text("## t-1 · Invoices — finished\nThe count is — done") })];
		expect(rowsOf(calls)[0]).toMatchObject({ status: "unknown", findings: "" });
		expect(rowsOf(calls, [row("t-1", "pending")])[0]).toMatchObject({ status: "unknown", title: "Invoices" });
	});

	it("does not take a stray heading and the line under it for a section", () => {
		const stray = "Top\n## t-2 · Orders\nStatus — failed: 3 late";
		const result = text(join(done("t-1", stray), done("t-2", "orders")));
		const rows = rowsOf([call({ input: { tasks: tasks.slice(0, 2) }, result })], [row("t-2", "pending")]);
		expect(statuses(rows)).toEqual(["done", "done"]);
		expect(rows.map((r) => r.findings)).toEqual([stray, "orders"]);
	});

	it("claims nothing from a heading it cannot read a status in", () => {
		const calls = [oneTask({ result: text("## t-1 · Invoices — finished\nx") })];
		expect(rowsOf(calls)[0]).toMatchObject({ status: "unknown", findings: "" });
		expect(headerOf(calls)).toEqual({ text: "Handed to 1 helper", status: "neutral" });
		expect(rowsOf(calls, [helper("t-1", "done")])[0].status).toBe("done");
	});

	it("does not take task t-10's section for task t-1", () => {
		const two = [{ task_id: "t-1" }, { task_id: "t-10" }];
		const rows = rowsOf([call({ input: { tasks: two }, result: text("## t-10 · Ten — done\nten") })]);
		expect(statuses(rows)).toEqual(["notrun", "done"]);
	});

	it("keeps a dashed title whole", () => {
		const result = text(join(
			"## t-1 · Sales — North — done\nx",
			"## t-2 · Orders — open — failed: Timed out. Handle it yourself.",
			"## t-3 · Stock — Handed back. Ask the user — they know.",
		));
		const rows = rowsOf([call({ result })]);
		expect(rows.map((r) => r.title)).toEqual(["Sales — North", "Orders — open", "Stock"]);
		expect(statuses(rows)).toEqual(["done", "failed", "failed"]);
	});

	// A reason may hold a dash of its own.
	it("reads a not run reason with a dash in it as not run", () => {
		const reason = "no open plan task with this id. That plan has ended — call plan_create.";
		expect(statuses(rowsOf([oneTask({ result: text(notRun("t-1", reason)) })]))).toEqual(["notrun"]);
	});

	it("gives a done task with no findings nothing to open", () => {
		const result = text(done("t-1", "(no findings returned)"));
		expect(rowsOf([oneTask({ result })])[0].findings).toBe("");
	});

	it("prefers the run section over a not run one for a duplicated id", () => {
		const result = text(join(done("t-1"), notRun("t-1", "duplicate task_id in this call.")));
		expect(statuses(rowsOf([oneTask({ result })]))).toEqual(["done"]);
	});

	// A section AR writes for an item without an id ends the findings before it.
	it("makes no row of a section without an id", () => {
		const result = text(join(done("t-1"), "## ? — not run: each item must be an object."));
		const rows = rowsOf([oneTask({ result })]);
		expect(rows).toHaveLength(1);
		expect(rows[0].findings).toBe("findings");
	});

	it("reads a task missing from a readable result as not run", () => {
		const calls = [call({ result: text(join(done("t-1"), done("t-2"))) })];
		const planRows = [row("t-3", "done")];
		expect(statuses(rowsOf(calls, planRows))).toEqual(["done", "done", "notrun"]);
		expect(headerOf(calls, planRows)).toEqual({ text: "2 of 3 helpers finished", status: "error" });
	});

	it("does not credit a helper with a task the model finished itself", () => {
		const calls = [call({ result: text(join(done("t-1"), done("t-2"), notRun("t-3"))) })];
		const rows = rowsOf(calls, [row("t-3", "done", { note: "did it", duration_ms: 5 })]);
		expect(rows[2]).toMatchObject({ status: "notrun", note: "", durationMs: null, title: "Stock" });
	});

	it("keeps a failed helper failed after the model marks the row done", () => {
		const calls = [oneTask({ result: text(failed("t-1")) })];
		expect(statuses(rowsOf(calls, [helper("t-1", "done")]))).toEqual(["failed"]);
		expect(headerOf(calls)).toEqual({ text: "No helper finished", status: "error" });
	});

	it("takes failed and skipped notes from the helper row", () => {
		const calls = [call({ result: text(join(done("t-1"), failed("t-2"), `${section("t-3", "skipped: Stopped")}. Handle it yourself.`)) })];
		const rows = rowsOf(calls, [
			helper("t-1", "done", { note: "not shown" }),
			helper("t-2", "failed", { note: "Out of time" }),
			helper("t-3", "skipped", { note: "Stopped" }),
		]);
		expect(rows.map((r) => r.note)).toEqual(["", "Out of time", "Stopped"]);
		expect(statuses(rows)).toEqual(["done", "failed", "skipped"]);
	});

	it("does not borrow another plan's row with the same id", () => {
		const calls = [oneTask({ result: text("## t-1 · Old task — done\nx") })];
		const [only] = rowsOf(calls, [helper("t-1", "done", { title: "New task", duration_ms: 9000 })]);
		expect(only).toMatchObject({ title: "Old task", durationMs: null });
	});

	it("reads a result sent as a string or a content wrapper", () => {
		for (const result of [allDone, { content: text(allDone) }]) {
			expect(statuses(rowsOf([call({ result })]))).toEqual(["done", "done", "done"]);
		}
	});

	it("reads tasks sent as a JSON string", () => {
		const block = call({ input: { tasks: JSON.stringify(tasks) }, result: text(allDone) });
		expect(rowsOf([block])).toHaveLength(3);
	});

	it("ignores a task without an id and trims the others", () => {
		const input = { tasks: [{ instructions: "A" }, null, { task_id: " t-2 " }] };
		const rows = rowsOf([call({ input, result: text(done("t-2")) })]);
		expect(rows.map((r) => r.id)).toEqual(["t-2"]);
		expect(rows[0].status).toBe("done");
	});
});

describe("helper rows from a result that was cut short", () => {
	const truncated = { _truncated: true, preview: '[{"text": "## t-1', _note: "full result available on reload" };

	it("claims nothing about a result cut short", () => {
		const calls = [call({ result: truncated })];
		const planRows = [row("t-1", "pending"), row("t-2", "done"), row("t-3", "pending")];
		const rows = rowsOf(calls, planRows);
		expect(statuses(rows)).toEqual(["unknown", "unknown", "unknown"]);
		expect(rows.map((r) => r.findings)).toEqual(["", "", ""]);
		expect(headerOf(calls, planRows)).toEqual({ text: "Handed to 3 helpers", status: "neutral" });
	});

	it("treats an offloaded or budget-cut result as unreadable", () => {
		const offloaded = text("[Offloaded: 1 blocks, ~9,000 tokens]\n## t-1 · Invoices — done");
		const budgetCut = [
			{ text: done("t-1") },
			{ text: "\n\n[Truncated: this result was 50,000 characters, over the limit]" },
		];
		const socketCut = `${done("t-1")}\n\n…[truncated — full result available on reload]`;
		for (const result of [offloaded, budgetCut, socketCut, [], null]) {
			expect(statuses(rowsOf([call({ result })]))).toEqual(["unknown", "unknown", "unknown"]);
		}
	});

	it("keeps a budget notice out of the findings", () => {
		const result = [{ text: allDone }, { text: "\n\n[Budget: tool results have used 1 of 2 characters]" }];
		const rows = rowsOf([call({ result })]);
		expect(rows.map((r) => r.findings)).toEqual(["findings", "findings", "findings"]);
	});

	it("still trusts helper rows when the result is cut short", () => {
		const calls = [call({ result: truncated })];
		const planRows = ["t-1", "t-2", "t-3"].map((id) => helper(id, "done"));
		expect(headerOf(calls, planRows)).toEqual({ text: "3 helpers finished", status: "complete" });
	});
});

describe("helper rows of an errored or cancelled call", () => {
	const planRows = [helper("t-1", "done"), helper("t-2", "running")];

	// streamManager.finalizeRunningBlocks marks a call "error" after a long silence, when its
	// helpers may still have run; blockHandlers.handleToolCancelled marks a cancelled one
	// "cancelled".
	const ended = (status) => [call({ status, result: { message: "Timed out waiting for a response." } })];

	it("claims nothing about what had not finished when the call errored", () => {
		const calls = ended("error");
		expect(statuses(rowsOf(calls, planRows, true))).toEqual(["done", "unknown", "unknown"]);
		expect(headerOf(calls, planRows, true)).toEqual({ text: "Handed to 3 helpers", status: "neutral" });
	});

	it("stops an open helper row of a cancelled call, and claims nothing without one", () => {
		const calls = ended("cancelled");
		expect(statuses(rowsOf(calls, planRows, true))).toEqual(["done", "stopped", "unknown"]);
		expect(headerOf(calls, planRows, true)).toEqual({ text: "Helpers stopped", status: "stopped" });
	});
});

describe("helper rows across calls", () => {
	it("does not add rows for a refused second call", () => {
		const calls = [call({ result: text(allDone) }), call({ id: "d2", result: text(REFUSED) })];
		expect(statuses(rowsOf(calls))).toEqual(["done", "done", "done"]);
	});

	it("prefers a queued retry over a refused call", () => {
		const calls = [call({ result: text(REFUSED) }), call({ id: "d2", status: "running", result: null })];
		expect(statuses(rowsOf(calls, [], true))).toEqual(["queued", "queued", "queued"]);
	});

	// The turn holds one plan block, so an earlier call that ran nothing reads the titles of a later
	// plan that reuses its ids.
	it("gives a task one row when it runs after a call that ran nothing, however the plan is titled", () => {
		const input = { tasks: tasks.slice(0, 2) };
		const calls = [
			call({ input, result: text(REFUSED) }),
			call({ id: "d2", input, result: text(join(done("t-1"), done("t-2"))) }),
		];
		const later = [
			row("t-1", "pending", { title: "Email the report" }),
			row("t-2", "pending", { title: "Archive it" }),
		];
		expect(headerOf(calls, later)).toEqual({ text: "2 helpers finished", status: "complete" });
		expect(rowsOf(calls, later).map((r) => [r.title, r.status])).toEqual([
			["Invoices", "done"],
			["Orders", "done"],
		]);

		// The later plan's own task is still another row: the merged one keeps the title it ran under.
		const third = call({
			id: "d3",
			input: { tasks: [tasks[0]] },
			result: text(`${section("t-1", "done", "Email the report")}\nsent`),
		});
		expect(rowsOf([...calls, third], later).map((r) => r.title)).toEqual([
			"Invoices",
			"Orders",
			"Email the report",
		]);
	});

	it("ranks an unknown outcome above not run", () => {
		const calls = [oneTask({ result: null }), oneTask({ id: "d2", result: text(REFUSED) })];
		expect(statuses(rowsOf(calls))).toEqual(["unknown"]);
		expect(statuses(rowsOf([...calls].reverse()))).toEqual(["unknown"]);
	});
});

// A second plan_create in the turn replaces the plan block, and the model may reuse its ids.
describe("helper rows of a second plan that reuses ids", () => {
	const two = tasks.slice(0, 2);
	const newTitles = { "t-1": "Refunds", "t-2": "Returns" };
	const sectionsOf = (titles, status) =>
		text(join(...two.map(({ task_id }) => `## ${task_id} · ${titles[task_id]} — ${status}`)));
	const planOf = (status) => two.map(({ task_id }) => helper(task_id, status, { title: newTitles[task_id] }));
	const batch = (id, titles, status) => call({ id, input: { tasks: two }, result: sectionsOf(titles, status) });
	const failedStatus = "failed: Timed out. Handle it yourself.";

	it("adds the second batch's rows while it runs", () => {
		const calls = [batch("d1", TITLES, "done"), call({ id: "d2", input: { tasks: two }, status: "running", result: null })];
		const planRows = planOf("running");
		const rows = rowsOf(calls, planRows, true);
		expect(rows.map((r) => r.title)).toEqual(["Invoices", "Orders", "Refunds", "Returns"]);
		expect(statuses(rows)).toEqual(["done", "done", "running", "running"]);
		expect(rows.map((r) => r.taskId)).toEqual(["t-1", "t-2", "t-1", "t-2"]);
		expect(new Set(rows.map((r) => r.id)).size).toBe(4);
		expect(rows.slice(0, 2).map((r) => r.id)).toEqual(["t-1", "t-2"]);
		expect(headerOf(calls, planRows, true)).toEqual({ text: "Helpers working · 2 of 4 done", status: "running" });
	});

	// The refused call reads the new plan's titles, but it ran nothing to give a row to.
	it("adds no rows for a call refused after the plan was replaced", () => {
		const refused = call({ id: "d2", input: { tasks: two }, result: text(REFUSED) });
		const rows = rowsOf([batch("d1", TITLES, "done"), refused], planOf("running"));
		expect(rows.map((r) => r.title)).toEqual(["Invoices", "Orders"]);
		expect(statuses(rows)).toEqual(["done", "done"]);
	});

	it.each([
		["the second batch all failed", "done", failedStatus],
		["the first batch failed and the second did not", failedStatus, "done"],
	])("counts both batches when %s", (_name, first, second) => {
		const calls = [batch("d1", TITLES, first), batch("d2", newTitles, second)];
		const planRows = planOf(second === "done" ? "done" : "failed");
		expect(rowsOf(calls, planRows)).toHaveLength(4);
		expect(headerOf(calls, planRows)).toEqual({ text: "2 of 4 helpers finished", status: "error" });
	});
});

describe("helper row titles", () => {
	it("names rows from the headings without a plan block", () => {
		expect(rowsOf([call({ result: text(allDone) })]).map((r) => r.title)).toEqual(["Invoices", "Orders", "Stock"]);
	});

	it("numbers a row that has no name anywhere", () => {
		const rows = rowsOf([call({ result: null })]);
		expect(rows.map((r) => r.title)).toEqual(["Subtask 1", "Subtask 2", "Subtask 3"]);
	});
});

describe("delegation header", () => {
	it("words one helper in the singular", () => {
		const running = oneTask({ status: "running", result: null });
		expect(headerOf([running], [], true).text).toBe("Helper working");
		expect(headerOf([running], [], false).text).toBe("Helper stopped");
		expect(headerOf([oneTask({ result: text(done("t-1")) })]).text).toBe("1 helper finished");
		expect(headerOf([oneTask({ result: null })]).text).toBe("Handed to 1 helper");
	});

	const unlisted = (extra) => call({ input: { tasks: "not json" }, result: null, ...extra });

	it("says helpers are starting before it can read any task", () => {
		expect(headerOf([unlisted({ status: "running" })], [], true)).toEqual({ text: "Starting helpers…", status: "running" });
		expect(headerOf([unlisted({ status: "running" })])).toEqual({ text: "Helpers stopped", status: "stopped" });
	});

	it("says no helper ran when nothing it can read ran", () => {
		const refused = unlisted({ result: text("Nothing to delegate.") });
		expect(headerOf([refused])).toEqual({ text: "No helper ran", status: "error" });
	});

	it.each(["error", "cancelled"])("does not say a call that ended %s ran no helper", (status) => {
		const ended = unlisted({ status, result: text("Timed out waiting for a response.") });
		expect(headerOf([ended])).toEqual({ text: "Used helpers", status: "neutral" });
	});

	it("only says helpers were used when it cannot tell what ran", () => {
		for (const result of [null, text(done("t-1"))]) {
			expect(headerOf([unlisted({ result })])).toEqual({ text: "Used helpers", status: "neutral" });
		}
	});
});
