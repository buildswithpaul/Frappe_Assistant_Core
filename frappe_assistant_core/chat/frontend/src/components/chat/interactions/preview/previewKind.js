/**
 * Which approvals show the thing itself instead of its fields (approval-cards spec §5.2, §5.6).
 *
 * Allowlists, not keyword matching: a false "delete" paints a harmless call red, and a false
 * "message" claims a call sends something. So `remove_label` is not a delete and a CRM
 * `get_contact` that carries an email is not a message.
 */

import { isMessageTool } from "@/utils/messageTools";
import { reasonField } from "@/utils/toolNames";
import { appPresentation } from "./presenters";
import { updateChanges } from "./updateChanges";

// A connected app's own tool names (AR's reason.app_tool) that send, draft or answer a message.
const MESSAGE_APP_TOOLS = new Set(["send_message", "send_email", "create_draft", "update_draft", "reply", "forward"]);
const RECIPIENT_KEYS = ["to", "recipients", "email"];
const COPY_KEYS = ["cc", "bcc"];
// A reply in a thread can name no recipient: the thread decides who reads it.
const THREAD_KEYS = ["threadId", "thread_id", "messageId", "message_id"];
// An HTML body first: it is what the recipient reads when a call sends both. Gmail's forward calls
// its note forwardText.
const BODY_KEYS = ["htmlBody", "html_body", "body", "message", "text", "content", "forwardText"];
const ATTACHMENT_KEYS = ["attachments", "attachmentIds", "attachment_ids"];
const DELETE_PREFIXES = /^(delete|trash)_/;

// The input keys that describe an app's item, in the order a person would recognise it by. Model-
// supplied, so they never name what a delete acts on (the id does); `name` is too generic to trust.
export const ITEM_LABEL_KEYS = ["summary", "title", "subject"];

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const hasText = (value) => typeof value === "string" && value.trim() !== "";
const hasValue = (value) => hasText(value) || (Array.isArray(value) && value.length > 0) || isObject(value);

// A recipient object as "Name <address>": the name alone could hide where the message goes (R10).
// Microsoft Graph nests the pair as { emailAddress: { name, address } }.
function personOf(value) {
	if (isObject(value.emailAddress)) return personOf(value.emailAddress);
	const name = [value.name, value.displayName].find(hasText)?.trim();
	const address = [value.email, value.address, value.emailAddress].find(hasText)?.trim();
	if (name && address && name !== address) return `${name} <${address}>`;
	return address || name || "";
}

// The commas that separate addresses: not one inside a quoted name ("Nair, Priya" <p@x.com>).
const UNQUOTED_COMMA = /,(?=(?:[^"]*"[^"]*")*[^"]*$)/;

// A recipient string's parts. Quotes shield a comma only when they pair up: an odd quote leaves the
// reading ambiguous, so every comma splits and the card shows more parts, never fewer (R12).
function splitRecipients(text) {
	const balanced = (text.match(/"/g) || []).length % 2 === 0;
	return text
		.split(balanced ? UNQUOTED_COMMA : ",")
		.map((part) => part.trim())
		.filter(Boolean);
}

/** The people one recipient value names, every one shown: a string split at its commas, an object by personOf. */
export function peopleOf(value) {
	if (Array.isArray(value)) return value.flatMap(peopleOf);
	if (isObject(value)) return [personOf(value)].filter(Boolean);
	if (!hasText(value)) return [];
	return splitRecipients(value);
}

const ANGLED = /<([^<>]*)>/g;
const BARE_ADDRESS = /[^\s<>,;"]+@[^\s<>,;"]+/g;
const bareAddresses = (text) => text.match(BARE_ADDRESS) || [];

// Every address one shown recipient names, in lower case: each <…> (its bare addresses, else its
// text) and each bare local@domain outside them. "evil@y.com <boss@x.com>" names two.
function addressesIn(person) {
	const angled = [...person.matchAll(ANGLED)].flatMap(([, inner]) => {
		const found = bareAddresses(inner);
		return found.length ? found : [inner.trim()].filter(Boolean);
	});
	return [...angled, ...bareAddresses(person.replace(ANGLED, " "))].map((address) => address.toLowerCase());
}

/**
 * How many people a message reaches: every address once, in any case, across all its recipients.
 * An entry that names no address counts once by its text, whether it is a name or a fragment an
 * odd quote split off: the card cannot tell which, and counting it errs high, never low (R12).
 */
export function reachCount(people) {
	const addresses = new Set();
	const names = new Set();
	for (const person of people) {
		const found = addressesIn(person);
		if (found.length) found.forEach((address) => addresses.add(address));
		else names.add(person.trim().toLowerCase());
	}
	return addresses.size + names.size;
}

/** Everyone a message input names (to, recipients, email, then cc and bcc), none dropped or merged. */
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

// Gmail's and Drive's trash tools, whose trash keeps an item for 30 days. Another app's trash_* may
// not keep anything, so it reads as the delete it may be.
const TRASH_TOOLS = new Set(["trash_thread", "trash_message", "trash_file"]);

/** True for an app tool that moves its item to a trash it can be restored from. */
export function isTrashTool(appTool) {
	return TRASH_TOOLS.has(String(appTool ?? "").toLowerCase());
}

/** True for an input that reads as a calendar event: a start, an end and a title. */
export function isEventInput(input) {
	if (!isObject(input)) return false;
	const times = (hasValue(input.startTime) && hasValue(input.endTime)) || (isObject(input.start) && isObject(input.end));
	return times && (hasText(input.summary) || hasText(input.title));
}

function isAppMessage(appTool, input) {
	if (!MESSAGE_APP_TOOLS.has(appTool)) return false;
	// An update_draft keeps its draft's recipients, so it may name only the draft.
	const draft = appTool === "update_draft" && hasText(input.draftId);
	return draft || RECIPIENT_KEYS.some((key) => peopleOf(input[key]).length) || THREAD_KEYS.some((key) => hasText(input[key]));
}

/**
 * 'message' | 'app' | 'delete' | 'event' | 'update', or null when the card shows its fields. 'app' is
 * a connected app's tool its presenter says in words (presenters/).
 */
export function previewKind(block) {
	if (!block) return null;
	const input = isObject(block.input) ? block.input : {};
	const appTool = String(reasonField(block, "app_tool") || "").toLowerCase();
	// FAC's own tools arrive unprefixed and with no app_tool; a second FAC connection's
	// `prod_delete_document` is another site's record, which this site cannot preview.
	const managed = !appTool;
	if (isMessageTool(block.tool_name) || isAppMessage(appTool, input)) return "message";
	if (appTool && appPresentation(block)) return "app";
	if ((managed && block.tool_name === "delete_document") || DELETE_PREFIXES.test(appTool)) return "delete";
	if (isEventInput(input)) return "event";
	// Only an update the preview can show whole: a diff, a rename or a table keeps the field list.
	if (managed && block.tool_name === "update_document" && updateChanges(input)) return "update";
	return null;
}
