/**
 * The update preview's data (approval-cards spec §5.2): what a managed update_document changes, and
 * each field's value now beside the value it gets.
 */

import { fieldLabel } from "@/utils/toolLabel";
import { isCustomisationDoctype, isValidateOnly, renameKeys } from "../customisation";
import { displayValue, documentCount, flattenInput, isCodeField } from "../helpers";

// The keys that name the record; every other key the update writes is a change.
const IDENTITY_KEYS = ["doctype", "name", "docname"];

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const hasText = (value) => typeof value === "string" && value.trim() !== "";
const isScalar = (value) => value === null || ["string", "number", "boolean"].includes(typeof value);

/**
 * `[{field, value}]` for each field an update_document writes, when the preview can show all of
 * them. null when the card needs its full field list instead: several records, a check that saves
 * nothing, find-and-replace edits, a rename, a customisation, code, a child table or a list.
 */
export function updateChanges(input) {
	if (!isObject(input) || documentCount(input) || isValidateOnly("update_document", input)) return null;
	if (Array.isArray(input.edits) && input.edits.length) return null;
	if (renameKeys("update_document", input).length) return null;
	const flat = flattenInput(input);
	const name = flat.name ?? flat.docname;
	if (!hasText(flat.doctype) || name == null || name === "" || isCustomisationDoctype(flat.doctype)) return null;
	const changes = Object.entries(flat).filter(([key]) => !IDENTITY_KEYS.includes(key));
	const plain = changes.every(([key, value]) => isScalar(value) && !isCodeField(key, flat.doctype, flat));
	return changes.length && plain ? changes.map(([field, value]) => ({ field, value })) : null;
}

/**
 * The preview's rows. `current` is the record preview's `values`: null when the record could not be
 * read, and a field it leaves out (one the user may not read) shows its new value alone.
 */
export function changeRows(changes, current) {
	return changes.map(({ field, value }) => {
		const known = isObject(current) && Object.hasOwn(current, field);
		const before = known ? displayValue(field, current[field]) : null;
		const after = displayValue(field, value);
		return { field, label: fieldLabel(field), before, after, unchanged: known && before === after };
	});
}
