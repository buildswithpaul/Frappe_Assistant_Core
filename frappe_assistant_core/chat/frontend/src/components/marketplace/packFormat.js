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

/** "1 page, plus skills and prompts": what a pack gives, its pages first, for a card. */
export function includesLine(counts = {}) {
	const pages = counts.pages ? plural(counts.pages, "{0} page", "{0} pages") : "";
	const assistant = Boolean(counts.skills || counts.prompts);
	if (pages && assistant) return __("{0}, plus skills and prompts", [pages]);
	return pages || (assistant ? __("Skills and prompts") : "");
}

const STATUS_THEMES = { Installed: "green", "Update available": "blue", Blocked: "red", Incompatible: "orange" };

/** The frappe-ui Badge theme for a pack's installed status. */
export const statusTheme = (status) => STATUS_THEMES[status] || "gray";

/** "FAC Page ToDo board, FAC Skill Daily review": exactly the records an uninstall deletes. */
export function recordsLine(records = []) {
	return records
		.filter((record) => record.deletable)
		.map((record) => `${record.doctype} ${record.title}`)
		.join(", ");
}

/** The roles typed into a page's field, as a list. */
export function parseRoles(text) {
	return String(text || "")
		.split(",")
		.map((role) => role.trim())
		.filter(Boolean);
}
