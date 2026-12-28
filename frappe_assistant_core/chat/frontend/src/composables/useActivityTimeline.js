/**
 * Builds plain-language activity-timeline rows from a turn's tool_call blocks.
 * Each row = one external tool call, worded by stepPhrase. Pure + side-effect
 * free so it can be unit tested and reused. Internal tools (isInternalTool) are
 * skipped — they're plumbing, not user-facing actions.
 */

import { stepPhrase } from "@/components/chat/processing/stepPhrase";
import { isInternalTool } from "@/utils/internalTools";
import { appliesTo, awaitsCard, cardOf, failureReason, toolDeclined, toolFailed } from "@/utils/toolResult";

// A card in one of these states never got an answer here that would run its call.
const UNANSWERED_CARD_STATUSES = new Set(["expired", "resolved_elsewhere"]);

// What the words may claim about a call; the row's own status stays as the block has it. A call
// declined, or never allowed, did not run, so nothing overrides that.
function wordingStatus(block, blocks, status, live) {
	if (block.status !== "running" || status === "declined") return status;
	if (awaitsCard(block, blocks)) return "waiting";
	if (UNANSWERED_CARD_STATUSES.has(cardOf(block, blocks)?.status)) return "declined";
	return live ? status : "stopped";
}

/**
 * What a row's icon may claim: `row.status`, except that a call still marked `running` is "waiting"
 * while its card is unanswered, and "stopped" once the turn has ended.
 */
export function rowIconStatus(row, live) {
	if (row.status !== "running") return row.status;
	if (row.waiting) return "waiting";
	return live ? "running" : "stopped";
}

/**
 * One row for one tool_call block, or null when the block isn't a user-facing
 * tool call. Exposed per-block so a renderer can build rows in place and keep
 * the turn's chronology, instead of hoisting every row into a second list.
 *
 * `blocks` is the turn's blocks: a tool the person declined is matched to its card there and
 * reads "declined", not "error". `live` is false once the turn has ended, so a call left
 * `running` is not worded as in flight.
 *
 * `labelPrefix`, `target` and `labelSuffix` are `label` in parts, so a renderer can emphasize
 * the touched record (spec §3.2) without parsing the flat string back apart.
 */
export function toolRowFrom(block, blocks = [], live = true) {
	if (!block || block.type !== "tool_call") return null;
	if (isInternalTool(block)) return null;

	const declined = toolDeclined(block, blocks);
	// "running" | "success" | "error" | "declined" | "cancelled"
	const status = declined ? "declined" : toolFailed(block) ? "error" : block.status;
	const words = wordingStatus(block, blocks, status, live);
	const phrase = stepPhrase(block, { status: words });

	return {
		id: block.id,
		status,
		// Held at an unanswered card: `status` still says running, but nothing is under way.
		waiting: words === "waiting",
		label: phrase.text,
		labelPrefix: phrase.prefix,
		target: phrase.target,
		labelSuffix: phrase.suffix,
		toolName: block.tool_name,
		reason: declined ? "" : failureReason(block),
		appliesTo: appliesTo(block),
		hasTarget: phrase.target !== null,
		block, // raw block for the expandable I/O drawer
	};
}

export function buildTimelineRows(blocks, live = true) {
	const rows = [];
	for (const block of blocks || []) {
		const row = toolRowFrom(block, blocks, live);
		if (row) rows.push(row);
	}
	return rows;
}

export function useActivityTimeline(blocks) {
	return { rows: buildTimelineRows(blocks) };
}

export function toolDurationMs(block) {
	if (typeof block?.duration_ms === "number") return block.duration_ms;
	if (!block?.startTime || !block?.endTime) return null;
	const ms = new Date(block.endTime).getTime() - new Date(block.startTime).getTime();
	return Number.isFinite(ms) && ms >= 0 ? ms : null;
}
