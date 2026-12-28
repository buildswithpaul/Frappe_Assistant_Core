/**
 * One row per delegated subtask of a turn's `delegate` calls, and the card header that sums them
 * up. Nothing here claims a step is happening, or happened, unless AR said so.
 *
 * - Rows come from the call's input `tasks` (an array, or a JSON string when the model
 *   double-encodes it), by task_id. Two calls naming an id share a row when it is the same task:
 *   a later plan in the turn may reuse an id for another one.
 * - A finished call's result says what happened: AR writes one section per task,
 *   "## <id> · <title> — <status>", or "## <id> — not run: …" for a rejected task. A readable
 *   result without a section for a task did not run it: AR answers a refused call in plain text
 *   with status success.
 * - A result shortened on the way (a `_truncated` socket preview or its note, an offloaded or
 *   budget-cut result) is unreadable: it leaves the outcome to the plan, or unknown.
 * - A plan row counts only when marked `helper: true`: the model marks its own rows too.
 */

import { __ } from "@/utils/i18n";

const TRUNCATION_NOTE = "…[truncated — full result available on reload]";
const OFFLOADED_PREFIX = "[Offloaded:";
const BUDGET_CUT_NOTICE = "[Truncated: this result was";
const NO_FINDINGS = "(no findings returned)";

const RUN_SECTION = /^## .+ · .+ — /m;

const SETTLED = new Set(["done", "failed", "skipped"]);
// Which call's row wins when two calls name the same task.
const RANK = { done: 3, failed: 3, skipped: 3, running: 2, queued: 2, stopped: 1, unknown: 1, notrun: 0 };

const callEnded = (call) => call.status === "error" || call.status === "cancelled";

function taskIds(input) {
	let tasks = input?.tasks;
	if (typeof tasks === "string") {
		try {
			tasks = JSON.parse(tasks);
		} catch {
			return [];
		}
	}
	if (!Array.isArray(tasks)) return [];
	// Trimmed, as the result and the plan name them.
	return tasks.map((task) => String(task?.task_id || "").trim()).filter(Boolean);
}

// The text of the result's first item, or null when there is none or it was shortened. Later
// items are notices to the model, never findings.
function readableText(result) {
	if (result?._truncated) return null;
	const content = Array.isArray(result) ? result : result?.content;
	const items =
		typeof result === "string"
			? [result]
			: (Array.isArray(content) ? content : [])
					.map((item) => item?.text)
					.filter((text) => typeof text === "string");
	const text = items[0]?.trimEnd() ?? "";
	const shortened =
		text.endsWith(TRUNCATION_NOTE) ||
		text.startsWith(OFFLOADED_PREFIX) ||
		items.some((item) => item.includes(BUDGET_CUT_NOTICE));
	return text && !shortened ? text : null;
}

function headingStatus(ending) {
	if (ending === "done") return "done";
	if (ending.startsWith("skipped:")) return "skipped";
	if (ending.startsWith("not run")) return "notrun";
	return "failed";
}

// The result's sections by task id, and the ids whose heading has no status to read. A section
// starts only at a heading in a form AR writes: any other "## " line belongs to the findings,
// which may hold headings naming a task. A title may run over lines only when it is the plan's
// own, so a status is never taken from the text under a heading. The first status after the
// title counts, so a handed back message ending in "— done" stays handed back.
function readSections(text, ids, planRows) {
	// "?" is AR's heading for an item without an id.
	const known = [...ids, "?"].map((id) => id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
	const notRun = " — (not run:).*";
	const run = " · ((?:.|\\n(?!\\n|## ))*?) — (done$|(?:failed|skipped):.*|Handed back\\..*)";
	const planTitle = (id) => planRows.find((row) => row.id === id)?.title;
	const headings = [...text.matchAll(new RegExp(`^## (${known})(?:${notRun}|${run})$`, "gm"))].filter(
		([, id, , title]) => !title?.includes("\n") || title === planTitle(id)
	);
	const sections = new Map();
	headings.forEach((match, i) => {
		const [line, id, rejected, title = "", ending] = match;
		const status = headingStatus(rejected ?? ending);
		const body = status === "done" ? text.slice(match.index + line.length, headings[i + 1]?.index).trim() : "";
		const section = { title: title.trim(), status, findings: body === NO_FINDINGS ? "" : body };
		const earlier = sections.get(id);
		// AR adds a "not run" section for a repeated id: the one for the run wins.
		if (!earlier || (earlier.status === "notrun" && status !== "notrun")) sections.set(id, section);
	});
	const unread = new Set(
		[...text.matchAll(new RegExp(`^## (${known}) · `, "gm"))].map(([, id]) => id).filter((id) => !sections.has(id))
	);
	return { sections, unread };
}

// `result` is null for a call that has not finished, or whose result is unreadable.
function rowStatus(call, result, id, helper, live) {
	const settled = SETTLED.has(helper?.status) ? helper.status : null;
	if (call.status === "running") {
		if (settled) return settled;
		if (!live) return "stopped";
		return helper?.status === "running" ? "running" : "queued";
	}
	// A cancel stops what was still open. An error says nothing of the kind: a lost connection
	// marks a call "error" while its helpers may run on.
	if (call.status === "cancelled" && helper) return settled ?? "stopped";
	if (result) {
		const section = result.sections.get(id);
		if (section) return section.status;
		if (!result.unread.has(id)) return "notrun";
	}
	return settled ?? "unknown";
}

// One call's row for a task. `named` is the task's title as this call knows it, or "".
function callRow(call, result, id, planRows, live) {
	const planRow = planRows.find((row) => row.id === id);
	const helper = planRow?.helper === true ? planRow : null;
	const status = rowStatus(call, result, id, helper, live);
	const section = result?.sections.get(id);
	// Plan ids repeat from one plan to the next: a heading with another title is another task.
	const own = status !== "notrun" && (!section || section.title === helper?.title) ? helper : null;
	const hasNote = status === "failed" || status === "skipped";
	return {
		taskId: id,
		named: (section ? section.title : planRow?.title) || "",
		title: section?.title || planRow?.title || "",
		status,
		note: (hasNote && own?.note) || "",
		durationMs: own?.duration_ms ?? null,
		findings: section?.findings ?? "",
	};
}

// Puts a call's row with the latest one for the same task, keeping the higher ranked and its name.
// Two titles that differ are two tasks, unless one of the two calls did not run its task.
function addRow(rows, next) {
	const at = rows.findLastIndex(
		(row) =>
			row.taskId === next.taskId &&
			(next.status === "notrun" ||
				row.status === "notrun" ||
				!row.named ||
				!next.named ||
				row.named === next.named)
	);
	if (at < 0) {
		rows.push(next);
		return;
	}
	const row = rows[at];
	const winner = RANK[next.status] > RANK[row.status] ? next : row;
	rows[at] = { ...winner, named: winner.named || row.named || next.named };
}

/**
 * [{ id, taskId, title, status, note, durationMs, findings }] in the order the tasks were first
 * named. `id` is unique among the rows (a list key); `taskId` is the plan's id, which two rows
 * share when a second plan reused it, and is what live activity is keyed by.
 * `status` is "queued", "running", "done", "failed", "skipped", "notrun", "stopped" or
 * "unknown". `delegates` are the card's `delegate` calls; `turnBlocks` is the whole turn's,
 * which holds the plan. `live` is false once the turn has ended.
 */
export function helperRows(delegates, turnBlocks, live) {
	const planRows = turnBlocks.find((block) => block.type === "plan")?.tasks ?? [];
	const rows = [];
	for (const call of delegates) {
		const ids = taskIds(call.input);
		const text = call.status === "running" || callEnded(call) ? null : readableText(call.result);
		const result = text === null ? null : readSections(text, ids, planRows);
		for (const id of ids) addRow(rows, callRow(call, result, id, planRows, live));
	}
	const copies = new Map();
	return rows.map(({ named, ...row }, i) => {
		const copy = (copies.get(row.taskId) ?? 0) + 1;
		copies.set(row.taskId, copy);
		return {
			// "#" cannot be part of an AR task id.
			id: copy > 1 ? `${row.taskId}#${copy}` : row.taskId,
			...row,
			title: row.title || __("Subtask {0}", [i + 1]),
		};
	});
}

function ranNothing(call) {
	const text = callEnded(call) ? null : readableText(call.result);
	return text !== null && !RUN_SECTION.test(text);
}

// The header when no task id is readable, so there are no rows to count.
function describeUnlisted(delegates, live) {
	if (delegates.some((call) => call.status === "running")) {
		return live
			? { text: __("Starting helpers…"), status: "running" }
			: { text: __("Helpers stopped"), status: "stopped" };
	}
	if (delegates.every(ranNothing)) return { text: __("No helper ran"), status: "error" };
	return { text: __("Used helpers"), status: "neutral" };
}

/**
 * The card's summary line for its delegation, and the header state: "running", "complete",
 * "error", "stopped" or "neutral". Arguments as for helperRows.
 */
export function describeDelegation(delegates, turnBlocks, live) {
	const rows = helperRows(delegates, turnBlocks, live);
	if (!rows.length) return describeUnlisted(delegates, live);

	const count = (...statuses) => rows.filter((row) => statuses.includes(row.status)).length;
	const total = rows.length;
	const one = total === 1;
	const done = count("done");

	// Rows are open only on a live turn. No count of helpers here: some still wait their turn.
	if (count("running", "queued")) {
		const working = one ? __("Helper working") : __("Helpers working");
		const text = done ? `${working} · ${__("{0} of {1} done", [done, total])}` : working;
		return { text, status: "running" };
	}
	if (count("stopped")) {
		return { text: one ? __("Helper stopped") : __("Helpers stopped"), status: "stopped" };
	}
	if (count("unknown")) {
		const text = one ? __("Handed to 1 helper") : __("Handed to {0} helpers", [total]);
		return { text, status: "neutral" };
	}
	if (done === total) {
		const text = one ? __("1 helper finished") : __("{0} helpers finished", [total]);
		return { text, status: "complete" };
	}
	const text = done ? __("{0} of {1} helpers finished", [done, total]) : __("No helper finished");
	return { text, status: "error" };
}
