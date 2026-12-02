// Real approval inputs, shared by the frame's and the previews' specs so the two agree.

// A connected-app approval as blockHandlers keeps it: AR's reason keys sit on the block.
export const appBlock = (app, appTool, input) => ({
	id: `${appTool}-1`,
	tool_name: `${app.toLowerCase().replace(/ /g, "_")}_${appTool}`,
	app,
	app_tool: appTool,
	required: [],
	input,
	interrupts: [{ id: "i1", reason: { type: "approval", app, app_tool: appTool, required: [] } }],
});

// FAC's own tools arrive unprefixed, with no app keys.
export const managedBlock = (toolName, input, reason = {}) => ({
	id: `${toolName}-1`,
	tool_name: toolName,
	input,
	interrupts: [{ id: "i1", reason: { type: "approval", ...reason } }],
});

// Gmail's send_message, as the demo turn sent it.
export const GMAIL_SEND = { to: ["priya.nair@northwind.example"], subject: "Overdue invoices — November", body: "Hi Priya" };

// The same send with everything else a send can carry: a copy, a blind copy, an HTML body and files.
export const GMAIL_SEND_FULL = {
	...GMAIL_SEND,
	cc: ["accounts@northwind.example"],
	bcc: ["arjun@fac.example"],
	body:
		"<p>Hi Priya,</p><p>Three invoices from November are now <b>30+ days overdue</b> (₹4,82,300 in total). " +
		"Could you confirm a payment date this week?</p><p>Thanks,<br>Arjun</p>",
	attachments: [{ filename: "ACC-SINV-2026-00412.pdf" }, { filename: "ACC-SINV-2026-00413.pdf" }],
};

// Google Calendar's create_event, padded as the demo sent it (AR app-confirmations spec, Appendix A).
export const CALENDAR_CREATE_EVENT = {
	addGoogleMeetUrl: false,
	allDay: false,
	attachments: [],
	attendeeEmails: [],
	attendees: [],
	availability: "AVAILABILITY_UNSPECIFIED",
	calendarId: "primary",
	colorId: "",
	description: "",
	endTime: "2026-12-03T17:15:00",
	eventType: "DEFAULT",
	googleMeetUrl: "",
	guestPermissions: { guestsCanInviteOthers: false, guestsCanModify: false, guestsCanSeeGuests: false },
	location: "",
	notificationLevel: "ALL",
	overrideReminders: [],
	recurrenceData: [],
	startTime: "2026-12-03T17:00:00",
	summary: "FAC connector test",
	timeZone: "Asia/Kolkata",
	useDefaultReminders: true,
	visibility: "default",
	workingLocationProperties: {
		customLocationLabel: "",
		officeLocation: { buildingId: "", deskId: "", floorId: "", floorSectionId: "", label: "" },
		timeZone: "",
		type: "WORKING_LOCATION_TYPE_UNSPECIFIED",
	},
};

// FAC's delete_document and update_document, as the approval card specs call them.
export const DELETE_INVOICE = { doctype: "Sales Invoice", name: "ACC-SINV-2026-00412" };
export const UPDATE_TODO = { doctype: "ToDo", name: "TD-1", data: { status: "Closed", priority: "Low" } };

// What chat/api/record_preview.py returns for those two records.
export const INVOICE_RECORD = {
	doctype_label: "Sales Invoice",
	title: "Crest Hospitality",
	docstatus: 0,
	status: "Draft",
	identifying: [
		{ label: "Customer", value: "Crest Hospitality" },
		{ label: "Grand Total", value: "₹ 1,18,000.00" },
	],
	values: {},
};
export const TODO_RECORD = {
	doctype_label: "ToDo",
	title: "Call the bank",
	docstatus: 0,
	status: "Open",
	identifying: [],
	values: { status: "Open", priority: "Low" },
};
