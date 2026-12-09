/**
 * Stage logic and the stage strip for FAC Pages' tracker blocks.
 *
 * A stage cell is one stage of one record: its state, the text it shows and the detail a tooltip
 * and screen reader read. A norm is [expected, max] days: up to expected is current, up to max is
 * a warning, past max is late. rollUp folds a parent's children into one cell per stage.
 * Everything is set as text.
 */
import { __ } from "@/utils/i18n";

// Worst first: a roll-up shows the lowest-ranked state among a stage's children.
export const STAGE_STATES = ["late", "warning", "current", "not_started", "done", "not_applicable"];

const CLOSED = ["done", "not_applicable"];

const validNorm = (norm) =>
	Array.isArray(norm) && norm.length === 2 && norm.every((n) => typeof n === "number" && Number.isFinite(n));

const whole = (days) => Math.max(0, Math.floor(Number(days) || 0));

export function stageCell({ label, status, days, norm = null }) {
	if (status === "done") {
		return { state: "done", text: "✓", detail: __("{0}: done", [label]), days: 0, normText: "" };
	}
	if (status === "pending") {
		return { state: "not_started", text: "", detail: __("{0}: not started", [label]), days: 0, normText: "" };
	}
	if (status !== "active") {
		return { state: "not_applicable", text: "", detail: __("{0}: not applicable", [label]), days: 0, normText: "" };
	}
	const count = whole(days);
	const text = __("{0}d", [count]);
	let state = "current";
	let normText = text;
	let detail = __("{0}: {1} days in stage", [label, count]);
	if (validNorm(norm)) {
		const [lo, hi] = [Math.min(...norm), Math.max(...norm)];
		if (count > hi) state = "late";
		else if (count > lo) state = "warning";
		normText = __("{0}d (norm {1}/{2})", [count, lo, hi]);
		detail = __("{0}: {1} days in stage (norm {2}/{3})", [label, count, lo, hi]);
	}
	return { state, text, detail, days: count, normText };
}

const rank = (cell) => STAGE_STATES.indexOf(cell.state);

function firstOpenIndex(child, stages) {
	return stages.findIndex(({ key }) => {
		const cell = child.cells?.[key];
		return cell && !CLOSED.includes(cell.state);
	});
}

export function rollUp(children, stages) {
	const notApplicable = (label) => stageCell({ label, status: "na" });
	const cells = {};
	for (const { key, label } of stages) {
		let worst = null;
		for (const child of children) {
			const cell = child.cells?.[key];
			if (!cell) continue;
			const better = !worst || rank(cell) < rank(worst) || (rank(cell) === rank(worst) && cell.days > worst.days);
			if (better) worst = cell;
		}
		cells[key] = worst || notApplicable(label);
	}

	let lead = null;
	let linesDone = 0;
	for (const child of children) {
		const index = firstOpenIndex(child, stages);
		if (index < 0) {
			linesDone += 1;
			continue;
		}
		const cell = child.cells[stages[index].key];
		if (!lead || index < lead.index || (index === lead.index && cell.days > lead.cell.days)) {
			lead = { index, cell };
		}
	}
	const current = lead
		? {
				key: stages[lead.index].key,
				label: stages[lead.index].label,
				days: lead.cell.days,
				normText: lead.cell.normText,
			}
		: null;
	return { cells, current, linesDone, lines: children.length };
}

export function drawStrip(stages, cells, { thin = false } = {}) {
	const strip = document.createElement("div");
	strip.className = thin ? "mk-strip mk-strip-thin" : "mk-strip";
	strip.style.setProperty("--mk-stages", String(stages.length));
	for (const { key, label } of stages) {
		const cell = cells[key] || stageCell({ label, status: "na" });
		const span = document.createElement("span");
		span.className = `mk-stage mk-stage-${cell.state}`;
		span.dataset.detail = cell.detail;
		span.setAttribute("aria-label", cell.detail);
		span.setAttribute("tabindex", "0");
		span.textContent = thin ? "" : cell.text;
		strip.append(span);
	}
	return strip;
}
