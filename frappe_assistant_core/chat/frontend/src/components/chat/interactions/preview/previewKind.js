/**
 * Which approvals show the thing itself instead of its fields (approval-cards spec §5.2, §5.6).
 *
 * Allowlists, not keyword matching: a false "delete" paints a harmless call red, and a false
 * "message" claims a call sends something. So `remove_label` is not a delete and a CRM
 * `get_contact` that carries an email is not a message.
 */

import { isMessageTool } from "@/utils/messageTools";
import { updateChanges } from "./updateChanges";

// A connected app's own tool names (AR's reason.app_tool) that send, draft or answer a message.
const MESSAGE_APP_TOOLS = new Set(["send_message", "send_email", "create_draft", "update_draft", "reply", "forward"]);
const RECIPIENT_KEYS = ["to", "recipients", "email"];
const COPY_KEYS = ["cc", "bcc"];
// A reply or a draft in a thread can name no recipient: the thread decides who reads it.
const THREAD_KEYS = ["threadId", "thread_id", "messageId", "message_id"];
// An HTML body first: it is what the recipient reads when a call sends both.
const BODY_KEYS = ["htmlBody", "html_body", "body", "message", "text", "content"];
const ATTACHMENT_KEYS = ["attachments", "attachmentIds", "attachment_ids"];
const DELETE_PREFIXES = /^(delete|trash)_/;

// The input keys that name an app's item, in the order a person would recognise it by.
export const ITEM_LABEL_KEYS = ["summary", "title", "subject", "name"];

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const hasText = (value) => typeof value === "string" && value.trim() !== "";
const hasValue = (value) => hasText(value) || (Array.isArray(value) && value.length > 0) || isObject(value);

/** The people one recipient value names, each as given: a comma list split, an object by its name. */
export function peopleOf(value) {
	if (Array.isArray(value)) return value.flatMap(peopleOf);
	if (isObject(value)) return peopleOf(value.name || value.displayName || value.email || value.address || value.emailAddress);
	if (!hasText(value)) return [];
	return value.split(",").map((part) => part.trim()).filter(Boolean);
}

/** Everyone a message input names (to, recipients, email, then cc and bcc), each as given. */
export function recipientsOf(input) {
	if (!isObject(input)) return [];
	return [...RECIPIENT_KEYS, ...COPY_KEYS].flatMap((key) => peopleOf(input[key]));
}

/** A connected app's message call as its preview reads it: the envelope, subject, body and file count. */
export function messageDraft(input) {
	const source = isObject(input) ? input : {};
	return {
		to: RECIPIENT_KEYS.flatMap((key) => peopleOf(source[key])),
		cc: peopleOf(source.cc),
		bcc: peopleOf(source.bcc),
		subject: hasText(source.subject) ? source.subject : "",
		body: BODY_KEYS.map((key) => source[key]).find(hasText) || "",
		attachments: ATTACHMENT_KEYS.map((key) => source[key]).find(Array.isArray)?.length || 0,
	};
}

/** True for an app tool that moves its item to the trash rather than deleting it. */
export function isTrashTool(appTool) {
	return /^trash_/i.test(String(appTool ?? ""));
}

/** True for an input that reads as a calendar event: a start, an end and a title. */
export function isEventInput(input) {
	if (!isObject(input)) return false;
	const times = (hasValue(input.startTime) && hasValue(input.endTime)) || (isObject(input.start) && isObject(input.end));
	return times && (hasText(input.summary) || hasText(input.title));
}

function isAppMessage(appTool, input) {
	if (!MESSAGE_APP_TOOLS.has(appTool)) return false;
	return RECIPIENT_KEYS.some((key) => peopleOf(input[key]).length) || THREAD_KEYS.some((key) => hasText(input[key]));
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
	// Only an update the preview can show whole: a diff, a rename or a table keeps the field list.
	if (managed && block.tool_name === "update_document" && updateChanges(input)) return "update";
	return null;
}
