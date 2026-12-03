/**
 * The delete preview's record tile (approval-cards spec §5.2, §5.6): the identifier struck through,
 * and the details under it.
 */

import { __ } from "@/utils/i18n";
import { reasonField } from "@/utils/toolNames";
import { flattenInput } from "../helpers";
import { describedAs } from "./presenters/shared";
import { ITEM_LABEL_KEYS, isTrashTool } from "./previewKind";

// A record with no status field still says when it is submitted or cancelled; a draft says nothing,
// since docstatus 0 is also every record of a doctype that is never submitted.
const DOCSTATUS_LABELS = { 1: () => __("Submitted"), 2: () => __("Cancelled") };

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const hasText = (value) => typeof value === "string" && value.trim() !== "";
const asText = (value) => (value == null ? "" : String(value));

const ID_KEY = /(Id|_id)$/;

// The id the tool acts on, whole: its noun's own key (delete_event takes eventId, though calendarId
// may come first), else a bare `id`, else the first key that ends in Id or _id. A bare id outranks
// the rest because those usually name the item's owner or container (Gmail sends userId: "me").
function appItemId(appTool, input) {
	const noun = String(appTool).toLowerCase().replace(/^(delete|trash)_/, "");
	const own = [`${noun}Id`, `${noun}_id`, "id"].map((key) => asText(input[key])).find(hasText);
	if (own) return own;
	const key = Object.keys(input).find((candidate) => ID_KEY.test(candidate) && hasText(asText(input[candidate])));
	return key ? asText(input[key]) : "";
}

function recordDetails(record, doctype, identifier) {
	const status = hasText(record.status) ? record.status : DOCSTATUS_LABELS[record.docstatus]?.();
	const title = asText(record.title) !== identifier ? record.title : null;
	const identifying = Array.isArray(record.identifying) ? record.identifying.map((entry) => entry?.value) : [];
	const details = [record.doctype_label || doctype, status, title, ...identifying].map(asText).filter(hasText);
	return [...new Set(details)];
}

/**
 * `{identifier, details, trash}`. FAC's own delete reads its details from `record`, the record
 * preview: null until it loads, and when the user can't read it, it's gone or the call fails, and
 * the tile then shows the doctype and name. A connected app's delete reads its input.
 */
export function deleteTile(block, record = null) {
	const input = isObject(block?.input) ? block.input : {};
	const flat = flattenInput(input);
	const doctype = hasText(flat.doctype) ? flat.doctype : "";
	const appTool = reasonField(block, "app_tool");
	if (appTool) {
		const label = ITEM_LABEL_KEYS.map((key) => input[key]).find(hasText);
		// What the call acts on is its id (another FAC site's record: doctype and name), so the id
		// is the struck name. The label is the model's description: beside it, said as the model's,
		// never in its place ("old scratch copy" over a payroll file's id).
		const identifier = appItemId(appTool, input) || (doctype && asText(flat.name ?? flat.docname));
		return {
			identifier: identifier || "",
			details: [label && describedAs(label), doctype].filter(hasText),
			trash: isTrashTool(appTool),
		};
	}
	const identifier = asText(flat.name ?? flat.docname);
	const details = isObject(record) ? recordDetails(record, doctype, identifier) : [doctype].filter(hasText);
	return { identifier, details, trash: false };
}
