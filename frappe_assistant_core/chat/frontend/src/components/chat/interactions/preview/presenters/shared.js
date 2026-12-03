// What every app presenter returns: `{frame, body}`. `frame` overrides approvalFrame's words for the
// tool; `body` is `{component: "rows" | "delete" | "batch", props}` or null (ApprovalPreview maps the
// name to its component). Ids stay in "Show all fields", except the one a delete acts on.
import { __ } from "@/utils/i18n";

export const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
export const hasText = (value) => typeof value === "string" && value.trim() !== "";
export const amber = (label) => ({ label, tone: "amber" });
export const red = (label) => ({ label, tone: "red" });

/** An UpdatePreview row: a change reads "label → value", a fact "label value". */
export const changeRow = (field, label, after, fact = false) => ({ field, label, before: null, after, unchanged: false, fact });

export const rowsBody = (rows) => (rows.length ? { component: "rows", props: { rows } } : null);

/** A short quote of the user's own text for a sentence: one line, at most `max` characters. */
export function quote(text, max = 60) {
	const line = String(text ?? "").replace(/\s+/g, " ").trim();
	return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

/** "a, b and c": a list in a sentence. */
export function listText(items) {
	if (items.length < 2) return items.join("");
	return __("{0} and {1}", [items.slice(0, -1).join(", "), items[items.length - 1]]);
}

/**
 * The model's own name for an item, said as the model's: a call's summary, title or subject is
 * written by the model, so it never stands alone as what a delete or trash acts on.
 */
export const describedAs = (label) => __("FACO calls it “{0}”", [String(label).trim()]);

/**
 * A batchUpdate's requests as the changes a person reads, `[{type, body, boxText}]`: a Slides text
 * box and the text then put in it are one change. Anything that isn't a one-key request is dropped,
 * so the count the card's frame gives matches the list BatchChanges shows.
 */
export function groupRequests(requests) {
	const list = (Array.isArray(requests) ? requests : []).filter(isObject);
	const groups = [];
	for (let i = 0; i < list.length; i++) {
		const [type, raw] = Object.entries(list[i])[0] ?? [];
		if (!type) continue;
		const body = isObject(raw) ? raw : {};
		const next = list[i + 1]?.insertText;
		const boxed = type === "createShape" && body.shapeType === "TEXT_BOX" && isObject(next) && next.objectId === body.objectId;
		if (boxed && hasText(next.text)) {
			groups.push({ type, body, boxText: next.text });
			i += 1;
		} else groups.push({ type, body, boxText: null });
	}
	return groups;
}

const isCount = (value) => Number.isInteger(value);

// Rows written into a range that has all four bounds and fill it exactly leave nothing else in it.
function fillsRange(range, rows) {
	const { startRowIndex: r0, endRowIndex: r1, startColumnIndex: c0, endColumnIndex: c1 } = range;
	if (![r0, r1, c0, c1].every(isCount) || !Array.isArray(rows) || rows.length !== r1 - r0) return false;
	return rows.every((row) => Array.isArray(row?.values) && row.values.length === c1 - c0);
}

const isEmpty = (value) =>
	value === undefined || value === null || value === "" || (typeof value === "object" && Object.keys(value).length === 0);

// A masked field a cell leaves out, or sets empty, is cleared in that cell; `*` clears every field an
// empty cell does not set.
function cellClears(cell, fields) {
	const own = isObject(cell) ? cell : {};
	if (fields === "*") return Object.values(own).every(isEmpty);
	return fields.split(",").some((field) => isEmpty(own[field.trim().split(".")[0]]));
}

/**
 * `{fields, range, ofRange}` when a Sheets cell request clears content through its `fields` mask,
 * else null. updateCells writes its rows and clears the named fields in every other cell of its
 * `range` (all of it with no rows; `ofRange`), and in any written cell that leaves a named field out
 * or empty; repeatCell clears each named field its `cell` leaves out or empty, and `*` clears
 * everything. appendCells never clears.
 */
export function clearedRange(type, body) {
	const fields = String(body.fields ?? "").trim();
	if (!fields || (type !== "updateCells" && type !== "repeatCell")) return null;
	const range = isObject(body.range) ? body.range : null;
	if (type === "repeatCell") {
		return fields === "*" || cellClears(body.cell, fields) ? { fields, range, ofRange: Boolean(range) } : null;
	}
	const rows = Array.isArray(body.rows) ? body.rows : [];
	const cells = rows.flatMap((row) => (Array.isArray(row?.values) ? row.values : []));
	const covered = range ? fillsRange(range, body.rows) : true;
	if (!covered) return { fields, range, ofRange: true };
	return cells.some((cell) => cellClears(cell, fields)) ? { fields, range, ofRange: false } : null;
}
