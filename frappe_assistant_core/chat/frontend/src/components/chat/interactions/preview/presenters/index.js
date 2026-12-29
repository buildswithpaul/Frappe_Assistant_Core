/**
 * Connected-app tools whose card says what they do in their own words, keyed by AR's app_tool. A
 * presenter returns null when the call's shape isn't the one it knows, and the card keeps its
 * generic frame and field list.
 */
import { reasonField } from "@/utils/toolNames";
import { CALENDAR_PRESENTERS } from "./calendar";
import { GMAIL_PRESENTERS } from "./gmail";
import { isObject } from "./shared";
import { WORKSPACE_EDIT_PRESENTERS } from "./workspaceEdits";

const PRESENTERS = { ...GMAIL_PRESENTERS, ...CALENDAR_PRESENTERS, ...WORKSPACE_EDIT_PRESENTERS };

/** `{frame, body}` for a connected app's approval block, or null. */
export function appPresentation(block) {
	const tool = String(reasonField(block, "app_tool") || "").toLowerCase();
	if (!Object.hasOwn(PRESENTERS, tool)) return null;
	const input = isObject(block.input) ? block.input : {};
	const target = reasonField(block, "target");
	return PRESENTERS[tool](input, {
		app: reasonField(block, "app") || "",
		tool,
		target: isObject(target) ? target : null,
	});
}
