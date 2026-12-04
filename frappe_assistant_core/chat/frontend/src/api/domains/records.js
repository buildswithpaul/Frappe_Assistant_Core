import { getCall } from "../_core";

// Read-only look at a record for the delete and update approval cards. The server checks read
// permission and returns only what the user could see in the Desk.
export const records = {
	// A GET query cannot carry a list, so the requested field names travel as a JSON string.
	preview: (doctype, name, fields = []) =>
		getCall("frappe_assistant_core.chat.api.record_preview", {
			doctype,
			name,
			fields: JSON.stringify(fields),
		}),
};
