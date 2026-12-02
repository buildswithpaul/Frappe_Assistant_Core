/**
 * The delete preview's record tile (approval-cards spec §5.2, §5.6): the identifier struck through,
 * and the details under it.
 */

import { __ } from "@/utils/i18n";
import { reasonField } from "@/utils/toolNames";
import { flattenInput } from "../helpers";
import { ITEM_LABEL_KEYS, isTrashTool } from "./previewKind";

// A record with no status field still says when it is submitted or cancelled; a draft says nothing,
// since docstatus 0 is also every record of a doctype that is never submitted.
const DOCSTATUS_LABELS = { 1: () => __("Submitted"), 2: () => __("Cancelled") };

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const hasText = (value) => typeof value === "string" && value.trim() !== "";
const asText = (value) => (value == null ? "" : String(value));

// An app item's id key follows its noun: delete_event takes eventId, trash_file takes fileId.
function appItemId(appTool, input) {
	const noun = String(appTool).toLowerCase().replace(/^(delete|trash)_/, "");
	return [`${noun}Id`, `${noun}_id`, "id"].map((key) => asText(input[key])).find(hasText) || "";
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
		return {
			identifier: label || appItemId(appTool, input),
			details: doctype ? [doctype] : [],
			trash: isTrashTool(appTool),
		};
	}
	const identifier = asText(flat.name ?? flat.docname);
	const details = isObject(record) ? recordDetails(record, doctype, identifier) : [doctype].filter(hasText);
	return { identifier, details, trash: false };
}
