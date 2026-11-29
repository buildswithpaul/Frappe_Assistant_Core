/**
 * The sections of a ```tabs or ```accordion fence, whichever way the model wrote them:
 *
 * - a JSON list of objects with a title and a content (`[{"label": "…", "content": "…"}]`), or an
 *   object holding that list under `tabs`, `sections` or `items`, the way it writes the callout
 *   and metric fences;
 * - a JSON object mapping each title to its content;
 * - the documented form: a `## Title` heading per section with its markdown under it.
 *
 * Each section is `{ title, content }`, content being markdown. A body that is none of these is
 * read as headings, so whatever the model wrote stays visible rather than vanishing.
 */

const TITLE_KEYS = ["title", "label", "name", "heading", "tab", "section"];
const CONTENT_KEYS = ["content", "body", "text", "markdown", "description", "details", "value"];
const LIST_KEYS = ["tabs", "sections", "items"];

function firstString(item, keys) {
	for (const key of keys) {
		if (typeof item[key] === "string" && item[key].trim()) return item[key].trim();
	}
	return "";
}

function contentOf(item) {
	for (const key of CONTENT_KEYS) {
		const value = item[key];
		if (Array.isArray(value) && value.every((line) => typeof line === "string")) {
			return value.join("\n").trim();
		}
	}
	return firstString(item, CONTENT_KEYS);
}

function fromList(items) {
	return items
		.filter((item) => item && typeof item === "object" && !Array.isArray(item))
		.map((item) => ({ title: firstString(item, TITLE_KEYS), content: contentOf(item) }))
		.filter((section) => section.title || section.content);
}

function fromJson(text) {
	const trimmed = text.trim();
	if (!trimmed.startsWith("[") && !trimmed.startsWith("{")) return null;
	let parsed;
	try {
		parsed = JSON.parse(trimmed);
	} catch {
		return null;
	}
	if (Array.isArray(parsed)) return fromList(parsed);
	if (!parsed || typeof parsed !== "object") return null;
	const listKey = LIST_KEYS.find((key) => Array.isArray(parsed[key]));
	if (listKey) return fromList(parsed[listKey]);
	const entries = Object.entries(parsed);
	if (entries.length && entries.every(([, value]) => typeof value === "string")) {
		return entries.map(([title, content]) => ({ title, content: content.trim() }));
	}
	return null;
}

function fromHeadings(text) {
	return text
		.split(/^## /m)
		.filter((part) => part.trim())
		.map((part) => {
			const newline = part.indexOf("\n");
			if (newline === -1) return { title: part.trim(), content: "" };
			return { title: part.slice(0, newline).trim(), content: part.slice(newline + 1).trim() };
		});
}

/** The `{ title, content }` sections of a fence body. */
export function parseSections(body) {
	const text = typeof body === "string" ? body : "";
	const json = fromJson(text);
	return json && json.length ? json : fromHeadings(text);
}
