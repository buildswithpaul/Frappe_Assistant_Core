/**
 * Pure summary-text logic for ProcessingCard's status line. Kept side-effect
 * free so the live/completed phrasing can be unit tested without mounting the
 * component. Mirrors the live SSE block shape produced by blockHandlers.js.
 * A single step is worded as its row is (toolRowFrom); delegated work as its helpers did
 * (describeDelegation).
 *
 * `blocks` is one card's steps. `turnBlocks` is the whole turn's: a pending or batched approval card
 * renders outside the processing card, so a call's own card is looked up there, as is the plan.
 */

import { toolRowFrom } from "@/composables/useActivityTimeline";
import { isInternalTool } from "@/utils/internalTools";
import { describeDelegation } from "./delegationOutcome";
import { __ } from "@/utils/i18n";
import { awaitsCard, failureReason, toolDeclined, toolFailed } from "@/utils/toolResult";

const SUMMARY_REASON_MAX = 80;

export const isDelegate = (b) => b.type === "tool_call" && b.tool_name === "delegate";

// " (1 failed: why)", " (2 declined)" or " (1 failed, 1 declined)": a step the person turned down is
// not a failure, so the two are counted apart and only a failure carries a reason.
function outcomeSuffix(failed, declined) {
	if (!failed.length && !declined.length) return "";
	const reason = failed.map((b) => failureReason(b, SUMMARY_REASON_MAX)).find(Boolean);
	const counts = !declined.length
		? __("{0} failed", [failed.length])
		: !failed.length
			? __("{0} declined", [declined.length])
			: __("{0} failed, {1} declined", [failed.length, declined.length]);
	return ` (${counts}${reason ? `: ${reason}` : ""})`;
}

const isRunningTool = (b) => b.type === "tool_call" && b.status === "running";

// A call held at its card is marked `running` but has not started.
const isUnderWay = (b, turnBlocks) => isRunningTool(b) && !awaitsCard(b, turnBlocks);

// Calls run in parallel, so the current one need not be the last block. A declined or waiting call
// is named only when no other is running.
function currentCall(list, turnBlocks) {
	const runs = (b) => isUnderWay(b, turnBlocks) && !toolDeclined(b, turnBlocks);
	return list.findLast(runs) ?? list.findLast(isRunningTool);
}

/** Whether these blocks hold work still in flight: the card's spinner and its header wording. */
export function isActiveCard(blocks, isStreaming, turnBlocks = blocks) {
	if (!isStreaming) return false;
	return (blocks || []).some(
		(b) => isUnderWay(b, turnBlocks) || (b.type === "thinking" && b.isStreaming)
	);
}

// The header while the turn streams, or "" when these blocks have nothing in flight. `open` is
// true when the card's rows are on screen, so the header need not repeat them.
function liveSummary(list, live, open, turnBlocks) {
	if (!isActiveCard(list, true, turnBlocks)) return "";
	const running = currentCall(list, turnBlocks);
	if (running?.tool_name === "delegate") {
		return describeDelegation(list.filter(isDelegate), turnBlocks, live).text;
	}
	if (open) return __("Working");
	const lastBlock = list[list.length - 1];
	if (lastBlock.type === "thinking" && lastBlock.isStreaming) return __("Thinking...");
	if (!running) return "";
	return isInternalTool(running) ? __("Preparing...") : toolRowFrom(running, turnBlocks, live).label;
}

// The header for a turn where only internal tools ran, if any.
function internalSummary(list, internal, live, turnBlocks) {
	const delegated = internal.filter(isDelegate);
	if (delegated.length > 0) return describeDelegation(delegated, turnBlocks, live).text;
	// Thinking outranks the internal-prep labels below it. A gpt-5.x turn
	// with Thinking on typically emits thinking + one internal get_skill,
	// which used to collapse to "Loaded skill documentation" and hid the
	// only visible sign that the toggle did anything. Delegation keeps
	// priority above this — it names real work the user should see.
	if (internal.length === 0 || list.some((b) => b.type === "thinking")) {
		return __("Thought about the request");
	}
	if (internal.length === 1 && internal[0].tool_name === "get_skill") {
		return __("Loaded skill documentation");
	}
	return __("Prepared for the task");
}

// `live` is false once the turn has ended: not streaming and not paused on a card.
export function processingSummary(blocks, isStreaming, live = isStreaming, open = false, turnBlocks = blocks) {
	const list = blocks || [];

	const current = isStreaming ? liveSummary(list, live, open, turnBlocks) : "";
	if (current) return current;

	const toolBlocks = list.filter((b) => b.type === "tool_call");
	const ext = toolBlocks.filter((b) => !isInternalTool(b));
	if (ext.length === 0) return internalSummary(list, toolBlocks, live, turnBlocks);

	const declined = ext.filter((b) => toolDeclined(b, turnBlocks));
	const failed = ext.filter((b) => !declined.includes(b) && toolFailed(b));
	const steps =
		ext.length === 1 ? toolRowFrom(ext[0], turnBlocks, live).label : __("{0} steps", [ext.length]);
	const own = `${steps}${outcomeSuffix(failed, declined)}`;
	const delegated = toolBlocks.filter(isDelegate);
	return delegated.length ? `${describeDelegation(delegated, turnBlocks, live).text} · ${own}` : own;
}

/**
 * The header icon's state once the card is not active: "error" when a tool really failed (not
 * when the person declined it), "stopped" when the turn ended with a tool still running, else the
 * delegation's own state (describeDelegation), or "complete". A `delegate` call's own status is
 * not read here: its helpers' outcome is, so the icon agrees with the text.
 */
export function processingStatus(blocks, isStreaming, live = isStreaming, turnBlocks = blocks) {
	const toolBlocks = (blocks || []).filter((b) => b.type === "tool_call");
	const steps = toolBlocks.filter((b) => !isDelegate(b));
	if (steps.some((b) => toolFailed(b) && !toolDeclined(b, turnBlocks))) return "error";
	if (!live && steps.some((b) => b.status === "running")) return "stopped";
	const delegated = toolBlocks.filter(isDelegate);
	return delegated.length ? describeDelegation(delegated, turnBlocks, live).status : "complete";
}
