import { __ } from "@/utils/i18n";

const plural = (n, one, many) => (n === 1 ? __(one, [n]) : __(many, [n]));

/** "1 skill · 2 prompts · 1 page" for a pack's item counts. */
export function countsLine(counts = {}) {
	return [
		counts.skills ? plural(counts.skills, "{0} skill", "{0} skills") : null,
		counts.prompts ? plural(counts.prompts, "{0} prompt", "{0} prompts") : null,
		counts.pages ? plural(counts.pages, "{0} page", "{0} pages") : null,
	]
		.filter(Boolean)
		.join(" · ");
}

/** "FAC Page board, FAC Skill SK-1": the records an uninstall deletes. */
export function recordsLine(items = []) {
	return items
		.filter((item) => !item.opted_out)
		.map((item) => `${item.doctype} ${item.name}`)
		.join(", ");
}

/** The roles typed into a page's field, as a list. */
export function parseRoles(text) {
	return String(text || "")
		.split(",")
		.map((role) => role.trim())
		.filter(Boolean);
}
