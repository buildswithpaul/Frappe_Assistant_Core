import { __ } from "@/utils/i18n";

// Words that stay upper case wherever a name is read as words: "add_crm_activity" → "Add CRM Activity",
// "calendar_id" → "Calendar ID".
const ACRONYMS = new Set([
	"crm", "pdf", "sql", "mcp", "api", "url", "hd", "id", "html", "cc", "bcc", "uom", "gst", "po", "sku",
]);

export function titleWord(word) {
	if (ACRONYMS.has(word.toLowerCase())) return word.toUpperCase();
	return word.charAt(0).toUpperCase() + word.slice(1);
}

/** A tool's name as a title, for a tool with no wording of its own: "send_email" → "Send Email". */
export function formatToolName(name) {
	if (!name) return "Tool";
	return name
		.replace(/_/g, " ")
		.replace(/([a-z])([A-Z])/g, "$1 $2")
		.split(" ")
		.map(titleWord)
		.join(" ");
}

/** A fieldname as a form would label it: "default_currency" → "Default currency", "calendarId" → "Calendar ID". */
export function fieldLabel(name) {
	const words = String(name ?? "")
		.replace(/([a-z0-9])([A-Z])/g, "$1 $2")
		.replace(/[_\s]+/g, " ")
		.trim()
		.toLowerCase()
		.split(" ")
		.map((word) => (ACRONYMS.has(word) ? word.toUpperCase() : word))
		.join(" ");
	return words.charAt(0).toUpperCase() + words.slice(1);
}

/** A connected app's own tool name in sentence case: "create_event" → "Create event". */
export function humanToolName(name) {
	return fieldLabel(name);
}

/** The first sentence of a tool description, without backticks or markdown emphasis. */
export function plainDescription(text) {
	const plain = String(text ?? "")
		.replace(/`/g, "")
		.replace(/(\*\*|__|\*|_)(\S(?:.*?\S)?)\1/g, "$2")
		.replace(/\s+/g, " ")
		.trim();
	const sentence = plain.match(/^.*?[.!?](?=\s|$)/);
	return sentence ? sentence[0] : plain;
}

// Ordered: create_draft/update_draft must win over plain create/update.
const VERB_RULES = [
	{ prefixes: ["update_draft"], kind: "draft", verb: () => __("Update draft") },
	{ prefixes: ["create_draft"], kind: "draft", verb: () => __("Save draft") },
	{ prefixes: ["send"], kind: "send", verb: () => __("Send") },
	{ prefixes: ["reply"], kind: "reply", verb: () => __("Reply") },
	{ prefixes: ["forward"], kind: "forward", verb: () => __("Forward") },
	{ prefixes: ["create"], kind: "create", verb: () => __("Create") },
	{ prefixes: ["update"], kind: "update", verb: () => __("Save changes") },
	{ prefixes: ["delete", "trash"], kind: "delete", verb: () => __("Delete") },
];

const startsWithWord = (name, prefix) => name === prefix || name.startsWith(`${prefix}_`);

/** The approve-button verb for a connected app's tool; "remove_*" stays generic on purpose. */
export function toolVerb(appTool) {
	const name = String(appTool ?? "").toLowerCase();
	const rule = VERB_RULES.find(({ prefixes }) => prefixes.some((prefix) => startsWithWord(name, prefix)));
	return rule ? { verb: rule.verb(), kind: rule.kind } : { verb: __("Approve"), kind: "generic" };
}
