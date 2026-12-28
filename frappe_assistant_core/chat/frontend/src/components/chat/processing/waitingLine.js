/**
 * The words shown between steps: what is happening, and a tip once the wait is long. Both say only
 * what the turn's blocks show. Pure.
 *
 * Each sentence is a literal `__()` call, so Frappe's extractor finds it, inside a function, so it is
 * translated when read.
 */

import { buildTimelineRows } from "@/composables/useActivityTimeline";
import { __ } from "@/utils/i18n";
import { isInternalTool } from "@/utils/internalTools";
import { toolDeclined, toolFailed } from "@/utils/toolResult";

// Cards, plans, sources and documents follow their step, so the line skips over them.
const isStep = (block) => block.type === "thinking" || block.type === "tool_call";

const LOOKUP_TOOLS = new Set(["list_documents", "get_document", "search_documents"]);

const carryingOn = () => __("Carrying on");

function beforeAnyStep(blocks, fileCount) {
	// With text or a card already out, the question has been read.
	if (blocks.some((b) => b.type === "text" || b.type === "interaction")) return carryingOn();
	if (!fileCount) return __("Reading your question");
	return fileCount === 1 ? __("Reading your question and your file") : __("Reading your question and your files");
}

function afterStep(step, blocks) {
	if (step.type === "thinking" || isInternalTool(step)) return __("Working out the next step");
	// A declined call arrives as a failed one, so this comes first.
	if (toolDeclined(step, blocks) || step.status === "cancelled") return carryingOn();
	if (toolFailed(step)) return __("Dealing with an error");
	return step.status === "success" ? __("Working through the results") : carryingOn();
}

export function waitingLine({ blocks, fileCount, busyRetrying }) {
	if (busyRetrying) return __("FAC Cloud is busy, retrying…");
	// A parallel call can still be running after a later one has finished.
	if (blocks.some((b) => b.type === "tool_call" && b.status === "running")) return carryingOn();
	const step = blocks.findLast(isStep);
	return step ? afterStep(step, blocks) : beforeAnyStep(blocks, fileCount);
}

/** One tip for this turn. `pick` chooses among those that apply; `touch` leaves out keyboard ones. */
export function waitingTip(blocks, pick, { touch = false } = {}) {
	const rows = buildTimelineRows(blocks);
	if (rows.some((row) => row.status === "success" && LOOKUP_TOOLS.has(row.toolName))) {
		return __("Ask for this as a PDF to share it.");
	}
	const tips = [__("Use Stop to cancel a long request.")];
	if (!touch) tips.push(__("Shift+Enter adds a new line."));
	if (rows.length) tips.push(__("Click a step to see what it read."));
	return tips[Math.trunc(Math.abs(pick)) % tips.length];
}
