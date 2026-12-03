// What every app presenter returns: `{frame, body}`. `frame` overrides approvalFrame's words for the
// tool; `body` is `{component: "rows" | "delete" | "batch", props}` or null (ApprovalPreview maps the
// name to its component). Ids never lead a card: they stay in "Show all fields".
import { __ } from "@/utils/i18n";

export const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
export const hasText = (value) => typeof value === "string" && value.trim() !== "";
export const amber = (label) => ({ label, tone: "amber" });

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
