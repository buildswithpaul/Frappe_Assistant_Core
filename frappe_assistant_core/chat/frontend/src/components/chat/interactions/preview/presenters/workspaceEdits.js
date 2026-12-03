/**
 * Docs update_doc, Sheets update_spreadsheet and Slides update_presentation: one batchUpdate each,
 * `{documentId | spreadsheetId | presentationId, requests: [{insertText: {...}}, ...]}` (the Google
 * MCP tool definitions). The card's frame needs only the count; BatchChanges, in the card's lazily
 * loaded preview, says each request in words.
 */
import { __ } from "@/utils/i18n";
import { amber, isObject } from "./shared";

const TITLES = {
	update_doc: () => __("Edit a document"),
	update_spreadsheet: () => __("Edit a spreadsheet"),
	update_presentation: () => __("Edit a presentation"),
};

// deleteSheet, deleteContentRange, deleteObject, deleteDimension ...
const removes = (requests) => requests.some((request) => isObject(request) && Object.keys(request).some((key) => key.startsWith("delete")));

function workspaceEdit(input, { app, tool }) {
	const requests = Array.isArray(input.requests) ? input.requests : [];
	if (!requests.length) return null;
	const count = requests.length;
	return {
		frame: {
			title: TITLES[tool](),
			// Google applies a batch whole or not at all.
			consequence:
				count === 1 ? __("FACO will make 1 change in {0}", [app]) : __("FACO will make {0} changes in {1}, all or none", [count, app]),
			risk: removes(requests) ? amber(__("Removes content")) : null,
		},
		body: { component: "batch", props: { requests } },
	};
}

export const WORKSPACE_EDIT_PRESENTERS = Object.fromEntries(Object.keys(TITLES).map((tool) => [tool, workspaceEdit]));
