// The plain field list of an approval card, in the order a person reads a form (approval-cards
// spec §5.3): what the tool requires first, then what it sets, then the empty and default values.
import { isTextList } from "./helpers";

const HTML_RE = /<\/?[a-z][a-z0-9-]*(\s[^<>]*)?\/?>/i;

// A Google enum field's "not set" value, by field, from the Calendar and Gmail MCP tool schemas.
// Keyed by field so free text that happens to end in _UNSPECIFIED is never taken for one.
const UNSET_ENUMS = {
	availability: "AVAILABILITY_UNSPECIFIED",
	notificationLevel: "NOTIFICATION_LEVEL_UNSPECIFIED",
	labelOption: "LABEL_OPTION_UNSPECIFIED",
	colorPreset: "LABEL_COLOR_PRESET_UNSPECIFIED",
	labelListVisibility: "LABEL_LIST_VISIBILITY_UNSPECIFIED",
	messageListVisibility: "MESSAGE_LIST_VISIBILITY_UNSPECIFIED",
	writeMode: "WRITE_MODE_UNSPECIFIED",
};

/** True when `key`'s value is its enum's unset sentinel (availability: AVAILABILITY_UNSPECIFIED). */
export const isUnsetEnum = (key, value) => Object.hasOwn(UNSET_ENUMS, key) && UNSET_ENUMS[key] === value;

/** Empty or default: "", null, [], {} and false say nothing a person needs to approve. */
export function isEmptyValue(value) {
	if (value === null || value === undefined || value === "" || value === false) return true;
	if (Array.isArray(value)) return value.length === 0;
	return typeof value === "object" && Object.keys(value).length === 0;
}

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const holdsStructure = (item) => item !== null && typeof item === "object" && Object.values(item).some((x) => x !== null && typeof x === "object");

/**
 * True for a value a form row or a table can't show whole: an object with fields, or a list holding
 * lists or rows with objects in them (a Docs batch's requests). The card shows it as formatted JSON.
 */
export function isNestedValue(value) {
	if (isObject(value)) return Object.keys(value).length > 0;
	return Array.isArray(value) && value.some((item) => Array.isArray(item) || holdsStructure(item));
}

/** True for a string carrying markup, which a card shows rendered (and sanitised), not as source. */
export function looksLikeHtml(value) {
	return typeof value === "string" && HTML_RE.test(value);
}

/** A list of plain text as one line: ["a@x.com", "b@x.com"] → "a@x.com, b@x.com". */
export function inlineList(value) {
	return isTextList(value) ? value.join(", ") : null;
}

/**
 * A connected app's fields, ordered: the keys in `required` first, then the others that have a
 * value, both in input order, then the empty ones. `primary` is what shows at first (at least
 * `primaryCount`, and every required field); `overflow` waits behind "Show all fields". Without
 * `required` (an older AR) the order is input order.
 */
export function orderAppFields(fields, required = [], primaryCount = 4) {
	const entries = Object.entries(fields || {});
	const asked = new Set(Array.isArray(required) ? required : []);
	const lead = entries.filter(([k]) => asked.has(k));
	const unset = (k, v) => isEmptyValue(v) || isUnsetEnum(k, v);
	const set = entries.filter(([k, v]) => !asked.has(k) && !unset(k, v));
	const empty = entries.filter(([k, v]) => !asked.has(k) && unset(k, v));
	const shown = [...lead, ...set];
	const cut = Math.max(primaryCount, lead.length);
	const primary = shown.slice(0, cut);
	const overflow = [...shown.slice(cut), ...empty];
	return { primary, overflow, overflowCount: overflow.length };
}
