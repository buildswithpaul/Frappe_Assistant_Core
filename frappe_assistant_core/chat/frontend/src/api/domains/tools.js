import { baseCall, getCall } from "../_core";

export const tools = {
	getLoading: () => getCall("frappe_assistant_core.chat.api.get_tool_loading"),

	// false gives the assistant every tool on every message; the server row follows the user everywhere.
	setLoading: (loadAsNeeded) =>
		baseCall("frappe_assistant_core.chat.api.set_tool_loading", { load_as_needed: loadAsNeeded }),

	listAvailable: () =>
		getCall(
			"frappe_assistant_core.chat.api.tools.list_available_tools"
		),

	listPreferences: () =>
		getCall(
			"frappe_assistant_core.chat.api.tools.list_tool_preferences"
		),

	setPreference: (toolName, preference) =>
		baseCall(
			"frappe_assistant_core.chat.api.tools.set_tool_preference",
			{
				tool_name: toolName,
				preference,
			}
		),

	// What a message tool will really send, for its approval card. `args` is the
	// tool's previewArgs (e.g. { ticket, message }). POST: an email can be longer than a URL.
	messagePreview: (toolName, args = {}) =>
		baseCall(
			"frappe_assistant_core.chat.api.message_preview.get_message_preview",
			{ tool_name: toolName, ...args }
		),

	// Stored values of the code fields an update_document call will change, for the old-vs-new diff.
	currentCode: (doctype, name, fields) =>
		getCall(
			"frappe_assistant_core.chat.api.current_code.get_current_code",
			{ doctype, name, fields: JSON.stringify(fields) }
		),

	// The code on a dormant DocType that a write opening it puts live, for its approval card. Pass
	// the DocType's name, or a Custom DocPerm whose DocType it is.
	codeGoingLive: ({ target, customDocperm }) =>
		getCall(
			"frappe_assistant_core.chat.api.doctype_code.get_code_going_live",
			customDocperm ? { custom_docperm: customDocperm } : { target }
		),

	// Where a Custom Field will land on its form (tab, section, collapsed), for its approval card.
	fieldPlacement: (doctype, insertAfter, fieldtype) =>
		getCall(
			"frappe_assistant_core.chat.api.field_placement.get_field_placement",
			{ doctype, insert_after: insertAfter, fieldtype }
		),
};
