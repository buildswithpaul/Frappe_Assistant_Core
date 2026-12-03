/**
 * Gmail's label, spam and trash tools as a card says them. Shapes from Gmail's MCP tools/list:
 * label_thread {threadId, labelIds}, update_message_labels {messageId, addLabelIds, removeLabelIds},
 * apply_sensitive_thread_label {threadId, labelOption: TRASH | SPAM}, trash_thread {threadId}.
 *
 * Gmail's own labels have readable ids (INBOX, STARRED). A label the user made is "Label_8": only
 * list_labels knows its name, so the card counts such labels and keeps the id in the field list.
 */
import { __ } from "@/utils/i18n";
import { amber, changeRow, hasText, listText, rowsBody } from "./shared";

const SYSTEM_LABELS = {
	INBOX: () => __("Inbox"),
	STARRED: () => __("Starred"),
	IMPORTANT: () => __("Important"),
	UNREAD: () => __("Unread"),
	SPAM: () => __("Spam"),
	TRASH: () => __("Trash"),
	CATEGORY_PERSONAL: () => __("Primary"),
	CATEGORY_SOCIAL: () => __("Social"),
	CATEGORY_PROMOTIONS: () => __("Promotions"),
	CATEGORY_UPDATES: () => __("Updates"),
	CATEGORY_FORUMS: () => __("Forums"),
};

const idsOf = (value) => (Array.isArray(value) ? value.filter(hasText) : []);
const labelName = (id) => (Object.hasOwn(SYSTEM_LABELS, id) ? SYSTEM_LABELS[id]() : null);
// A thread is what Gmail's inbox calls a conversation.
const target = (input) => (hasText(input.threadId) ? __("a conversation") : __("an email"));

/** "“Starred”, “Important” and 2 labels you made". */
export function labelText(ids) {
	const named = ids.map(labelName).filter(Boolean).map((name) => `“${name}”`);
	const made = ids.length - named.length;
	if (made) named.push(made === 1 ? __("1 label you made") : __("{0} labels you made", [made]));
	return listText(named);
}

function labels(input, { tool }) {
	const ids = idsOf(input.labelIds);
	if (!ids.length) return null;
	const add = tool.startsWith("label_");
	const what = target(input);
	const one = ids.length === 1 ? labelName(ids[0]) : null;
	let title;
	if (add) {
		if (one) title = __("Add label “{0}” to {1}", [one, what]);
		else title = ids.length === 1 ? __("Add a label to {0}", [what]) : __("Add {0} labels to {1}", [ids.length, what]);
	} else if (one) title = __("Remove label “{0}” from {1}", [one, what]);
	else title = ids.length === 1 ? __("Remove a label from {0}", [what]) : __("Remove {0} labels from {1}", [ids.length, what]);
	const many = ids.length > 1;
	return {
		frame: {
			title,
			primaryVerb: add ? (many ? __("Add labels") : __("Add label")) : many ? __("Remove labels") : __("Remove label"),
		},
		// One label Gmail names is already in the title.
		body: one ? null : rowsBody([changeRow("labelIds", __("Labels"), labelText(ids), true)]),
	};
}

function relabel(input) {
	const added = idsOf(input.addLabelIds);
	const removed = idsOf(input.removeLabelIds);
	if (!added.length && !removed.length) return null;
	const rows = [];
	if (added.length) rows.push(changeRow("addLabelIds", __("Adds"), labelText(added), true));
	if (removed.length) rows.push(changeRow("removeLabelIds", __("Removes"), labelText(removed), true));
	return { frame: { title: __("Change labels on {0}", [target(input)]), primaryVerb: __("Change labels") }, body: rowsBody(rows) };
}

const spam = (input, { app }) => ({
	frame: {
		title: __("Mark {0} as spam", [target(input)]),
		consequence: __("It moves to Spam in {0}", [app]),
		primaryVerb: __("Mark as spam"),
	},
	body: null,
});

const notSpam = (input) => ({
	frame: { title: __("Move {0} out of Spam", [target(input)]), primaryVerb: __("Not spam") },
	body: null,
});

// Trash keeps the item for 30 days: a plain button, not a red one.
const trash = (input, { app }) => ({
	frame: {
		title: __("Move {0} to Trash", [target(input)]),
		consequence: __("You can restore it from Trash in {0}", [app]),
		risk: amber(__("Moves to Trash")),
		primaryVerb: __("Move to Trash"),
		secondaryVerb: __("Keep it"),
		destructive: false,
	},
	body: null,
});

const restore = (input) => ({
	frame: { title: __("Restore {0} from Trash", [target(input)]), primaryVerb: __("Restore") },
	body: null,
});

function sensitive(input, context) {
	if (input.labelOption === "TRASH") return trash(input, context);
	return input.labelOption === "SPAM" ? spam(input, context) : null;
}

// Each needs the thread or message it acts on, else the card keeps its field list.
const acting = (present) => (input, context) =>
	hasText(input.threadId) || hasText(input.messageId) ? present(input, context) : null;

export const GMAIL_PRESENTERS = Object.fromEntries(
	Object.entries({
		label_thread: labels,
		label_message: labels,
		unlabel_thread: labels,
		unlabel_message: labels,
		update_message_labels: relabel,
		mark_thread_spam: spam,
		mark_message_spam: spam,
		unmark_thread_spam: notSpam,
		unmark_message_spam: notSpam,
		trash_thread: trash,
		trash_message: trash,
		untrash_thread: restore,
		untrash_message: restore,
		apply_sensitive_thread_label: sensitive,
		apply_sensitive_message_label: sensitive,
	}).map(([tool, present]) => [tool, acting(present)]),
);
