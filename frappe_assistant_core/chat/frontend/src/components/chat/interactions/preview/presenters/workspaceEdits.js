/**
 * Docs update_doc, Sheets update_spreadsheet and Slides update_presentation: one batchUpdate each,
 * `{documentId | spreadsheetId | presentationId, requests: [{insertText: {...}}, ...]}` (the Google
 * MCP tool definitions). The card's frame needs only the count; BatchChanges, in the card's lazily
 * loaded preview, says each request in words.
 */
import { __ } from "@/utils/i18n";
import { amber, clearedRange, groupRequests, hasText, red } from "./shared";

const TITLES = {
	update_doc: () => __("Edit a document"),
	update_spreadsheet: () => __("Edit a spreadsheet"),
	update_presentation: () => __("Edit a presentation"),
};

// What takes content away: a delete (deleteSheet, deleteContentRange, deleteObject ...), cells
// written over, values filled over a range, or text replaced with nothing.
const writesValues = (fields) => /(^|,)\s*(\*|userEnteredValue)/.test(String(fields ?? ""));
const REMOVES = {
	updateCells: () => true,
	repeatCell: (body) => writesValues(body.fields),
	replaceAllText: (body) => !hasText(body.replaceText),
	findReplace: (body) => !hasText(body.replacement),
};
const removes = (groups) =>
	groups.some(({ type, body }) => type.startsWith("delete") || (Object.hasOwn(REMOVES, type) && REMOVES[type](body)));

// A cell request that clears a range through its mask can't be undone from the card's side.
const clears = (groups) => groups.some(({ type, body }) => clearedRange(type, body));

function workspaceEdit(input, { app, tool }) {
	const requests = Array.isArray(input.requests) ? input.requests : [];
	// Counted as BatchChanges lists them: a text box and its text are one change.
	const groups = groupRequests(requests);
	if (!groups.length) return null;
	const count = groups.length;
	return {
		frame: {
			title: TITLES[tool](),
			// Google applies a batch whole or not at all.
			consequence:
				count === 1 ? __("FACO will make 1 change in {0}", [app]) : __("FACO will make {0} changes in {1}, all or none", [count, app]),
			risk: clears(groups) ? red(__("Can't be undone")) : removes(groups) ? amber(__("Removes content")) : null,
			destructive: clears(groups),
		},
		body: { component: "batch", props: { requests } },
	};
}

export const WORKSPACE_EDIT_PRESENTERS = Object.fromEntries(Object.keys(TITLES).map((tool) => [tool, workspaceEdit]));
