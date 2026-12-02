/**
 * Which approvals show the thing itself instead of its fields (approval-cards spec §5.2, §5.6).
 *
 * Allowlists, not keyword matching: a false "delete" paints a harmless call red, and a false
 * "message" claims a call sends something. So `remove_label` is not a delete and a CRM
 * `get_contact` that carries an email is not a message.
 */

import { isMessageTool } from "@/utils/messageTools";

// A connected app's own tool names (AR's reason.app_tool) that send, draft or answer a message.
const MESSAGE_APP_TOOLS = new Set(["send_message", "send_email", "create_draft", "update_draft", "reply", "forward"]);
const RECIPIENT_KEYS = ["to", "recipients", "email"];
const COPY_KEYS = ["cc", "bcc"];
// A reply or a draft in a thread can name no recipient: the thread decides who reads it.
const THREAD_KEYS = ["threadId", "thread_id", "messageId", "message_id"];
const DELETE_PREFIXES = /^(delete|trash)_/;

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const hasText = (value) => typeof value === "string" && value.trim() !== "";
const hasValue = (value) => hasText(value) || (Array.isArray(value) && value.length > 0) || isObject(value);

function people(value) {
	if (Array.isArray(value)) return value.flatMap(people);
	if (isObject(value)) return people(value.name || value.displayName || value.email || value.address || value.emailAddress);
	if (!hasText(value)) return [];
	return value.split(",").map((part) => part.trim()).filter(Boolean);
}

/** Everyone a message input names (to, recipients, email, then cc and bcc), each as given. */
export function recipientsOf(input) {
	if (!isObject(input)) return [];
	return [...RECIPIENT_KEYS, ...COPY_KEYS].flatMap((key) => people(input[key]));
}

/** True for an input that reads as a calendar event: a start, an end and a title. */
export function isEventInput(input) {
	if (!isObject(input)) return false;
	const times = (hasValue(input.startTime) && hasValue(input.endTime)) || (isObject(input.start) && isObject(input.end));
	return times && (hasText(input.summary) || hasText(input.title));
}

function isAppMessage(appTool, input) {
	if (!MESSAGE_APP_TOOLS.has(appTool)) return false;
	return RECIPIENT_KEYS.some((key) => people(input[key]).length) || THREAD_KEYS.some((key) => hasText(input[key]));
}

/** 'message' | 'delete' | 'event' | 'update', or null when the card shows its fields. */
export function previewKind(block) {
	if (!block) return null;
	const input = isObject(block.input) ? block.input : {};
	const appTool = String(block.app_tool || "").toLowerCase();
	// FAC's own tools arrive unprefixed and with no app_tool; a second FAC connection's
	// `prod_delete_document` is another site's record, which this site cannot preview.
	const managed = !appTool;
	if (isMessageTool(block.tool_name) || isAppMessage(appTool, input)) return "message";
	if ((managed && block.tool_name === "delete_document") || DELETE_PREFIXES.test(appTool)) return "delete";
	if (isEventInput(input)) return "event";
	if (managed && block.tool_name === "update_document") return "update";
	return null;
}
