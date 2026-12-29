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

// What AR reads of the event a delete_event names (app_call_target.py): reason.target.
export const DELETE_EVENT_TARGET = {
	summary: "Dentist",
	start: { dateTime: "2026-12-30T09:30:00Z", timeZone: "Asia/Kolkata" },
	end: { dateTime: "2026-12-30T10:00:00Z", timeZone: "Asia/Kolkata" },
	guests: false,
	recurring: false,
};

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

// The live run of 2026-12-03 (demo.fac-cloud.com): each call as its card showed it, its keys from
// the tool's own schema (Gmail's MCP tools/list; the Calendar, Docs, Sheets and Slides MCP tool
// definitions). Ids are the run's own; addresses are placeholders.
export const LIVE = {
	// r2-gmail-labelthread-card.png: "Label ids Label_8 / Thread ID 1a23a0ab2988e1e1"
	labelThread: { threadId: "1a23a0ab2988e1e1", labelIds: ["Label_8"] },
	// r2-gmail-trashthread-card.png
	trashThread: { threadId: "1a23a0ab2988e1e1" },
	// cal-update-card.png: four fields shown and "+ 18 more", AR padding every schema key
	updateEvent: {
		eventId: "0r3g0d3g32p01bg1tdukvma2h8",
		addGoogleMeetUrl: false,
		addedAttachments: [],
		addedAttendeeEmails: [],
		addedAttendees: [],
		allDay: false,
		availability: "AVAILABILITY_UNSPECIFIED",
		calendarId: "owner@example.com",
		colorId: "",
		description: "updated by FAC live run",
		endTime: "",
		googleMeetUrl: "",
		guestPermissions: { guestsCanInviteOthers: false, guestsCanModify: false, guestsCanSeeGuests: false },
		location: "",
		notificationLevel: "NOTIFICATION_LEVEL_UNSPECIFIED",
		overrideReminders: [],
		removedAttachmentFileUrls: [],
		removedAttendeeEmails: [],
		startTime: "",
		summary: "",
		timeZone: "",
		useDefaultReminders: false,
		visibility: "default",
	},
	// cal-delete-card.png; the run asked for "no notifications to anyone"
	deleteEvent: { eventId: "0r3g0d3g32p01bg1tdukvma2h8", calendarId: "owner@example.com", notificationLevel: "NONE" },
	// gmail-update-draft-card.png
	updateDraft: {
		draftId: "r-4266955815206384474",
		to: ["owner@example.com"],
		subject: "[FAC live run] draft",
		body: "draft body v2",
	},
	// r2-gmail-reply-card.png's prompt: forward with the note "forward from FAC live run"
	forward: { messageId: "1a23a0ab2988e1e1", to: ["owner@example.com"], forwardText: "forward from FAC live run" },
	// r2-slides-update-card.png: one text box with "FAC live run" on the first slide
	updatePresentation: {
		presentationId: "1nBb0X9xL68ikb-_zT37bsDsE7l6qu4Opf8l5yKW8ECY",
		requests: [
			{
				createShape: {
					objectId: "fac_live_run_box",
					shapeType: "TEXT_BOX",
					elementProperties: { pageObjectId: "p", size: { width: { magnitude: 300, unit: "PT" }, height: { magnitude: 50, unit: "PT" } } },
				},
			},
			{ insertText: { objectId: "fac_live_run_box", text: "FAC live run", insertionIndex: 0 } },
		],
	},
	updateDoc: {
		documentId: "1kQ3docLiveRun",
		requests: [
			{ insertText: { location: { index: 1 }, text: "FAC live run\n" } },
			{ replaceAllText: { containsText: { text: "draft", matchCase: true }, replaceText: "final" } },
		],
	},
	updateSpreadsheet: {
		spreadsheetId: "1sQ3sheetLiveRun",
		requests: [
			{ updateSheetProperties: { properties: { sheetId: 0, title: "FAC live run" }, fields: "title" } },
			{ duplicateSheet: { sourceSheetId: 0, newSheetName: "FAC live run copy" } },
			{ deleteDimension: { range: { sheetId: 0, dimension: "ROWS", startIndex: 10, endIndex: 13 } } },
		],
	},
	// r2-calendar-confirm-card.png: Calendar's own message, with its markdown
	calendarConfirm:
		'This agent wants to read **"Team offsite planning"** from an external user (**someone@example.org**). Do you want to allow this?',
};
