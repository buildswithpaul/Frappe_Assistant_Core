/**
 * Translation marker for the FAC Chat SPA.
 *
 * Same contract as the Desk widget's `t` (widget/panel/i18n.js): Frappe's
 * `window.__` when the page has loaded it, otherwise the English source with
 * {0}-style arguments filled in. The SPA shell does not load a translation
 * dictionary today, so this mostly marks strings; the call sites are ready
 * when one is added.
 */
const fill = (text, args) =>
	args ? String(text).replace(/\{(\d+)\}/g, (match, i) => args[i] ?? match) : text;

export function __(text, args) {
	if (typeof window !== "undefined" && typeof window.__ === "function") {
		return window.__(text, args);
	}
	return fill(text, args);
}

// Where an emphasised part goes in a sentence translated as a whole.
export const MARK = "\u0001";

/**
 * Splits a translated sentence around MARK, giving [before, after] to render around the emphasised
 * part. Call it on a literal `__("… {0} …", [MARK])` so the sentence stays one translation unit and
 * Frappe's extractor, which only finds a literal `__(`, still sees it.
 */
export const splitAround = (translated) => translated.split(MARK);
