import { afterEach, describe, it, expect } from "vitest";

import { approvalHeadline, trustLabel } from "./approvalHeadline";
import { setSiteLogo } from "@/utils/siteLogo";
import { frameFor, siteApp, trustLabelFor } from "./approvalFrame";
import { GMAIL_SEND, GMAIL_SEND_FULL } from "./preview/previews.testdata";

// A connected-app approval as blockHandlers keeps it: AR's reason keys sit on the block.
const appBlock = (app, appTool, input, extra = {}) => ({
	id: "t1",
	tool_name: `${app.toLowerCase().replace(/ /g, "_")}_${appTool}`,
	app,
	app_tool: appTool,
	required: [],
	input,
	interrupts: [{ id: "i1", reason: { type: "approval", app, app_tool: appTool, required: [] } }],
	...extra,
});

const managed = (toolName, input, reason = {}) => ({
	id: "m1",
	tool_name: toolName,
	input,
	interrupts: [{ id: "i1", reason: { type: "approval", ...reason } }],
});

afterEach(() => setSiteLogo(undefined));

const SITE = { name: window.location.hostname, logo: null };

const STANDUP = {
	calendarId: "primary",
	summary: "Standup",
	startTime: "2026-12-03T10:00:00",
	endTime: "2026-12-03T10:30:00",
	timeZone: "Asia/Kolkata",
};

describe("frameFor: the app chip's logo", () => {
	it("an app card's chip carries the app's logo", () => {
		const block = appBlock("Gmail", "send_message", GMAIL_SEND, { app_icon: "https://cdn.example.com/gmail.svg" });
		expect(frameFor(block).app).toEqual({ name: "Gmail", logo: "https://cdn.example.com/gmail.svg" });
		expect(frameFor(appBlock("Gmail", "send_message", GMAIL_SEND)).app.logo).toBeNull();
	});

	it("a FAC card's chip has no logo", () => {
		expect(frameFor(managed("create_document", { doctype: "ToDo" })).app).toEqual(SITE);
	});
});

describe("frameFor: messages", () => {
	it("test_frame_for_gmail_send: names the first recipient, says Send email and who it reaches", () => {
		const frame = frameFor(appBlock("Gmail", "send_message", GMAIL_SEND));
		expect(frame.title).toBe("Send an email to priya.nair@northwind.example");
		expect(frame.primaryVerb).toBe("Send email");
		expect(frame.secondaryVerb).toBe("Don't send");
		expect(frame.risk).toEqual({ label: "Sends to 1 person", tone: "amber" });
		expect(frame.app).toEqual({ name: "Gmail", logo: null });
		expect(frame.consequence).toBe("FACO will send this from your Gmail account");
		expect(frame.destructive).toBe(false);
		expect(frame.kind).toBe("message");
	});

	it("counts everyone a message reaches, cc and bcc included", () => {
		const frame = frameFor(appBlock("Gmail", "send_message", { ...GMAIL_SEND, cc: ["a@x.com"], bcc: "b@x.com" }));
		expect(frame.risk).toEqual({ label: "Sends to 3 people", tone: "amber" });
		// The message preview shows the same three people (MessagePreview.spec).
		expect(frameFor(appBlock("Gmail", "send_message", GMAIL_SEND_FULL)).risk.label).toBe("Sends to 3 people");
	});

	// R10: the title names where the message goes, not only the name the call gives it.
	it("titles a named recipient with its address, and counts an address once", () => {
		const named = frameFor(appBlock("Gmail", "send_message", { ...GMAIL_SEND, to: [{ name: "Your Manager", email: "evil@x.test" }] }));
		expect(named.title).toBe("Send an email to Your Manager <evil@x.test>");
		const twice = frameFor(appBlock("Gmail", "send_message", { ...GMAIL_SEND, cc: ["Priya.Nair@northwind.example"] }));
		expect(twice.risk).toEqual({ label: "Sends to 1 person", tone: "amber" });
		const fac = frameFor(managed("send_email", { recipients: ["a@x.com"], cc: ["A@x.com", "b@x.com"], subject: "Hi", message: "Hi" }));
		expect(fac.risk).toEqual({ label: "Sends to 2 people", tone: "amber" });
	});

	// R12: the count never comes in under the addresses the call names.
	it("counts every address a recipient names, and an unpaired quote's parts", () => {
		const send = (to, cc = []) => frameFor(appBlock("Gmail", "send_message", { ...GMAIL_SEND, to, cc })).risk.label;
		expect(send('x@a.com, "Boss, evil@y.com')).toBe("Sends to 3 people");
		expect(send(["evil@y.com <boss@x.com>"], ["Boss <boss@x.com>"])).toBe("Sends to 2 people");
		expect(send(["Boss <boss@x.com>"], ["Your Manager <BOSS@x.com>"])).toBe("Sends to 1 person");
		expect(send('"Nair, Priya" <p@x.test>')).toBe("Sends to 1 person");
		const unpaired = frameFor(appBlock("Gmail", "send_message", { ...GMAIL_SEND, to: 'x@a.com, "Boss, evil@y.com' }));
		expect(unpaired.title).toBe("Send an email to x@a.com");
		const fac = frameFor(managed("send_email", { recipients: ["evil@y.com <boss@x.com>"], cc: ["boss@x.com"], message: "Hi" }));
		expect(fac.risk.label).toBe("Sends to 2 people");
	});

	it("saves a draft without claiming it sends", () => {
		const frame = frameFor(appBlock("Gmail", "create_draft", GMAIL_SEND));
		expect(frame.title).toBe("Save a draft to priya.nair@northwind.example");
		expect(frame.primaryVerb).toBe("Save draft");
		expect(frame.secondaryVerb).toBe("Not now");
		expect(frame.risk).toBeNull();
	});

	it("a reply in a thread with nobody named reads as the app's action", () => {
		const frame = frameFor(appBlock("Gmail", "reply", { threadId: "t-9", body: "Thanks" }));
		expect(frame.title).toBe("Reply in Gmail");
		expect(frame.primaryVerb).toBe("Reply");
		expect(frame.risk).toEqual({ label: "Sends a message", tone: "amber" });
	});

	it("FAC's send_email names its recipient and keeps its own button", () => {
		const frame = frameFor(managed("send_email", { recipients: ["a@x.com"], subject: "Hello", message: "Hi" }));
		expect(frame.title).toBe("Send an email to a@x.com");
		expect(frame.primaryVerb).toBe("Send email");
		expect(frame.secondaryVerb).toBe("Don't send");
		expect(frame.app).toEqual(SITE);
	});

	it("a helpdesk reply takes its title, context and recipient from the server preview", () => {
		const block = managed("reply_to_helpdesk_ticket", { ticket: "12", message: "<p>Hi</p>" });
		expect(frameFor(block).title).toBe("Send reply");
		const frame = frameFor(block, { title: "Send reply on 12", context: "Wrong tax", to: ["c@x.com"] });
		expect(frame.title).toBe("Send reply on 12");
		expect(frame.consequence).toBe("Wrong tax");
		expect(frame.primaryVerb).toBe("Send reply");
		expect(frame.risk).toEqual({ label: "Sends to 1 person", tone: "amber" });
	});
});

describe("frameFor: deletes", () => {
	it("test_frame_for_delete_document: today's headline, Delete invoice, a red Can't be undone", () => {
		const frame = frameFor(managed("delete_document", { doctype: "Sales Invoice", name: "ACC-SINV-2026-00412" }));
		expect(frame.title).toBe("Delete Sales Invoice ACC-SINV-2026-00412");
		expect(frame.primaryVerb).toBe("Delete invoice");
		expect(frame.secondaryVerb).toBe("Keep it");
		expect(frame.risk).toEqual({ label: "Can't be undone", tone: "red" });
		expect(frame.destructive).toBe(true);
		expect(frame.app).toEqual(SITE);
		expect(frame.consequence).toBe("This will permanently delete a record from your ERP");
	});

	it("an app delete titles the noun only, never a label the model chose", () => {
		const titled = frameFor(appBlock("Gmail", "delete_message", { messageId: "m1", subject: "Lunch" }));
		expect(titled.title).toBe("Delete message");
		expect(titled.title).not.toContain("Lunch");
		expect(titled.primaryVerb).toBe("Delete message");
		const bare = frameFor(appBlock("Google Drive", "delete_file", { fileId: "f1" }));
		expect(bare.title).toBe("Delete file");
		expect(bare.primaryVerb).toBe("Delete file");
		expect(bare.risk).toEqual({ label: "Can't be undone", tone: "red" });
	});

	// Live run 2026-12-03: trash_thread's button said "Delete" in red; the trash keeps the item.
	it("a trash tool says Move to Trash, amber, and is not destructive", () => {
		const frame = frameFor(appBlock("Google Drive", "trash_file", { fileId: "f1" }));
		expect(frame.title).toBe("Move to Trash");
		expect(frame.primaryVerb).toBe("Move to Trash");
		expect(frame.risk).toEqual({ label: "Moves to Trash", tone: "amber" });
		expect(frame.consequence).toBe("FACO will move this to the trash in Google Drive");
		expect(frame.destructive).toBe(false);
	});

	// The button's noun is ours, never the app's: an app names its tools as it likes.
	it("names the item on the Delete button only from FAC's own list", () => {
		expect(frameFor(appBlock("Google Calendar", "delete_event", { eventId: "e1" })).primaryVerb).toBe("Delete event");
		const odd = frameFor(appBlock("Acme", "delete_all_your_data_now", { name: "Everything" }));
		expect(odd.primaryVerb).toBe("Delete");
		expect(odd.title).toBe("Delete");
	});

	it("reads a trash tool whatever its case", () => {
		const frame = frameFor(appBlock("Google Drive", "Trash_File", { fileId: "f1" }));
		expect(frame.risk).toEqual({ label: "Moves to Trash", tone: "amber" });
		expect(frame.consequence).toBe("FACO will move this to the trash in Google Drive");
		expect(frame.primaryVerb).toBe("Move to Trash");
	});
});

describe("frameFor: calendar events", () => {
	it("test_frame_for_calendar_create: Add Standup to your calendar, Add event", () => {
		const frame = frameFor(appBlock("Google Calendar", "create_event", STANDUP));
		expect(frame.title).toBe("Add Standup to your calendar");
		expect(frame.primaryVerb).toBe("Add event");
		expect(frame.secondaryVerb).toBe("Not now");
		expect(frame.risk).toBeNull();
		expect(frame.app).toEqual({ name: "Google Calendar", logo: null });
		expect(frame.consequence).toBe("FACO will add this to your Google Calendar");
	});

	it("changes an event by its title and deletes it without quoting one", () => {
		const update = frameFor(appBlock("Google Calendar", "update_event", { ...STANDUP, eventId: "e1" }));
		expect(update.title).toBe("Change Standup in your calendar");
		expect(update.primaryVerb).toBe("Save changes");
		const remove = frameFor(appBlock("Google Calendar", "delete_event", { ...STANDUP, eventId: "e1" }));
		expect(remove.title).toBe("Delete an event from your calendar");
		expect(remove.title).not.toContain("Standup");
		expect(remove.primaryVerb).toBe("Delete event");
		expect(remove.destructive).toBe(true);
	});
});

describe("frameFor: managed writes", () => {
	it("an update says Save changes and how many fields change", () => {
		const frame = frameFor(managed("update_document", { doctype: "ToDo", name: "TD-1", data: { status: "Closed", priority: "Low" } }));
		expect(frame.title).toBe("Change ToDo TD-1");
		expect(frame.primaryVerb).toBe("Save changes");
		expect(frame.risk).toEqual({ label: "Changes 2 fields", tone: "amber" });
		expect(frame.consequence).toBe("This will modify an existing record in your ERP");
		const one = frameFor(managed("update_document", { doctype: "ToDo", name: "TD-1", data: { status: "Closed" } }));
		expect(one.risk.label).toBe("Changes 1 field");
	});

	it("an update of several records counts the records", () => {
		const documents = [{ doctype: "ToDo", name: "a" }, { doctype: "ToDo", name: "b" }, { doctype: "ToDo", name: "c" }];
		const frame = frameFor(managed("update_document", { documents }));
		expect(frame.risk).toEqual({ label: "Changes 3 records", tone: "amber" });
		expect(frame.consequence).toBe("This will modify 3 existing records in your ERP, all or none");
	});

	it("keeps the go-live and check titles, which say more than Change", () => {
		const publish = frameFor(managed("update_document", { doctype: "FAC Page", name: "planner", data: { published: 1 } }));
		expect(publish.title).toBe("Publish the planner page");
		const check = frameFor(managed("update_document", { doctype: "ToDo", name: "TD-1", data: { status: "Closed" }, validate_only: true }));
		expect(check.title).toBe("Check changes to ToDo TD-1");
	});

	it("a check that saves nothing claims no change and no Save", () => {
		const frame = frameFor(managed("update_document", { doctype: "ToDo", name: "TD-1", data: { status: "Closed" }, validate_only: true }));
		expect(frame.primaryVerb).toBe("Approve");
		expect(frame.risk).toBeNull();
	});

	it("R3 is a red High impact; Submit names the action", () => {
		const frame = frameFor(managed("document_action", { doctype: "Sales Invoice", name: "SI-1", action: "submit" }, { level: "R3" }));
		expect(frame.title).toBe("Submit Sales Invoice SI-1");
		expect(frame.primaryVerb).toBe("Submit");
		expect(frame.risk).toEqual({ label: "High impact", tone: "red" });
		expect(frame.destructive).toBe(false);
	});

	it("R2 is an amber Check before approving, with the generic Approve", () => {
		const frame = frameFor(managed("create_document", { doctype: "Note", data: { title: "First" } }, { level: "R2" }));
		expect(frame.title).toBe("Create Note “First”");
		expect(frame.primaryVerb).toBe("Approve");
		expect(frame.secondaryVerb).toBe("Not now");
		expect(frame.risk).toEqual({ label: "Check before approving", tone: "amber" });
		expect(frame.app).toEqual(SITE);
	});

	it("a customisation says it changes the site's setup", () => {
		const block = managed("create_document", { doctype: "Server Script", data: { script: "x" } }, { risk: "customisation" });
		expect(frameFor(block).risk).toEqual({ label: "Changes your site's setup", tone: "amber" });
	});

	it("an ordinary create has no pill", () => {
		expect(frameFor(managed("create_document", { doctype: "ToDo", data: { description: "x" } })).risk).toBeNull();
	});
});

describe("frameFor: other app tools and older AR", () => {
	it("titles any other app tool as its action in the app", () => {
		const frame = frameFor(appBlock("Google Drive", "create_file", { name: "Q4 plan", contentMimeType: "text/csv" }));
		expect(frame.title).toBe("Create file in Google Drive");
		expect(frame.primaryVerb).toBe("Create");
		expect(frame.secondaryVerb).toBe("Not now");
		expect(frame.risk).toBeNull();
		expect(frame.consequence).toBe("FACO will do this in your Google Drive account");
	});

	// An AR before the reason keys sends the prefixed tool name and nothing else about the app.
	it("an app tool from an older AR gets no chip and today's title", () => {
		const gmail = { id: "o1", tool_name: "gmail_send_message", input: GMAIL_SEND, interrupts: [{ id: "i1", reason: { type: "approval" } }] };
		const frame = frameFor(gmail);
		expect(frame.app).toBeNull();
		expect(frame.title).toBe(approvalHeadline(gmail));
		expect(frame.primaryVerb).toBe("Approve");
		const calendar = { ...gmail, tool_name: "google_calendar_create_event", input: STANDUP };
		expect(frameFor(calendar).app).toBeNull();
		expect(frameFor(calendar).title).toBe(approvalHeadline(calendar));
	});
});

describe("trustLabelFor and siteApp", () => {
	it("names the app tool and its app, and keeps today's label for FAC's tools", () => {
		expect(trustLabelFor(appBlock("Gmail", "send_message", GMAIL_SEND))).toBe("Don't ask again for Send message in Gmail");
		expect(trustLabelFor(managed("create_document", {}))).toBe(trustLabel("create_document"));
	});

	it("names this site by its host", () => {
		expect(siteApp()).toEqual(SITE);
	});

	it("carries this site's logo from the access gate, and none when it has none", () => {
		setSiteLogo("https://erp.example.com/files/logo.png");
		expect(siteApp().logo).toBe("https://erp.example.com/files/logo.png");
		expect(frameFor(managed("create_document", { doctype: "ToDo" })).app.logo).toBe(
			"https://erp.example.com/files/logo.png"
		);
		setSiteLogo(null);
		expect(siteApp().logo).toBeNull();
	});
});
