import { describe, it, expect } from "vitest";

import { isEventInput, isTrashTool, messageDraft, peopleOf, previewKind, reachCount, recipientsOf } from "./previewKind";
import { GMAIL_SEND_FULL } from "./previews.testdata";

// A connected-app block as blockHandlers builds it from an AR interrupt that carries the reason keys.
const appBlock = (appTool, input, app = "Gmail") => ({
	tool_name: `${app.toLowerCase().replace(/ /g, "_")}_${appTool}`,
	app,
	app_tool: appTool,
	input,
});

// The calendar create_event payload a demo turn sent (AR app-confirmations spec, Appendix A).
const DEMO_EVENT = {
	addGoogleMeetUrl: false,
	allDay: false,
	attendeeEmails: [],
	calendarId: "primary",
	description: "",
	endTime: "2026-12-03T17:15:00",
	location: "",
	startTime: "2026-12-03T17:00:00",
	summary: "FAC connector test",
	timeZone: "Asia/Kolkata",
};

describe("previewKind: message", () => {
	it("is a message for every FAC message tool", () => {
		expect(previewKind({ tool_name: "send_email", input: {} })).toBe("message");
		expect(previewKind({ tool_name: "send_crm_email", input: {} })).toBe("message");
		expect(previewKind({ tool_name: "reply_to_helpdesk_ticket", input: { ticket: "12" } })).toBe("message");
	});

	it("is a message for an app's send, draft, reply or forward tool that names someone", () => {
		const to = { to: ["priya@northwind.example"], subject: "Overdue", body: "Hi" };
		for (const tool of ["send_message", "send_email", "create_draft", "update_draft", "reply", "forward"]) {
			expect(previewKind(appBlock(tool, to))).toBe("message");
		}
		expect(previewKind(appBlock("send_message", { recipients: "a@x.com", body: "Hi" }))).toBe("message");
		expect(previewKind(appBlock("create_draft", { email: "a@x.com", subject: "Hi" }))).toBe("message");
	});

	it("is a message for a reply that names only its thread", () => {
		expect(previewKind(appBlock("reply", { threadId: "t-1", body: "Thanks" }))).toBe("message");
	});

	it("is not a message for an allowed tool that names nobody and no thread", () => {
		expect(previewKind(appBlock("send_message", { body: "Hi" }))).toBeNull();
	});

	it("is not a message for any other app tool that happens to carry an email", () => {
		expect(previewKind(appBlock("get_contact", { email: "a@x.com" }, "Frappe CRM"))).toBeNull();
		expect(previewKind(appBlock("send_invite", { to: ["a@x.com"] }))).toBeNull();
	});
});

describe("previewKind: delete", () => {
	it("is a delete for FAC's own delete_document", () => {
		expect(previewKind({ tool_name: "delete_document", input: { doctype: "ToDo", name: "TD-1" } })).toBe("delete");
	});

	it("is a delete for an app tool that starts with delete_ or trash_", () => {
		expect(previewKind(appBlock("delete_event", { eventId: "e1" }, "Google Calendar"))).toBe("delete");
		expect(previewKind(appBlock("trash_file", { fileId: "f1" }, "Google Drive"))).toBe("delete");
	});

	it("is not a delete for remove_* tools, which take a label or a member off something", () => {
		expect(previewKind(appBlock("remove_label", { messageId: "m1", labelId: "L1" }))).toBeNull();
	});

	// A second FAC connection's tools arrive prefixed; only the managed site's own tool reads its records.
	it("is not a delete for a prefixed delete_document from an AR that sends no app keys", () => {
		expect(previewKind({ tool_name: "prod_delete_document", input: { doctype: "ToDo", name: "TD-1" } })).toBeNull();
	});
});

describe("previewKind: event", () => {
	it("is an event for the demo's create_event payload", () => {
		expect(previewKind(appBlock("create_event", DEMO_EVENT, "Google Calendar"))).toBe("event");
	});

	it("is an event for start and end objects with a title", () => {
		const input = { start: { dateTime: "2026-12-03T10:00:00" }, end: { dateTime: "2026-12-03T10:30:00" }, title: "Standup" };
		expect(previewKind(appBlock("update_event", input, "Google Calendar"))).toBe("event");
	});

	it("is not an event without a title, or with start and end as bare strings", () => {
		const listing = { calendarId: "primary", startTime: "2026-12-01T00:00:00", endTime: "2026-12-08T00:00:00" };
		expect(previewKind(appBlock("list_events", listing, "Google Calendar"))).toBeNull();
		expect(isEventInput({ start: "2026-12-03", end: "2026-12-04", summary: "Trip" })).toBe(false);
	});
});

describe("previewKind: update and everything else", () => {
	it("is an update for FAC's own update_document", () => {
		expect(previewKind({ tool_name: "update_document", input: { doctype: "ToDo", name: "TD-1", data: { status: "Closed" } } })).toBe(
			"update",
		);
	});

	// Each of these keeps its full field list: a diff, a notice, a child table or a record list.
	it("is not an update the preview can't show whole", () => {
		const update = (input) => previewKind({ tool_name: "update_document", input });
		expect(update({ doctype: "Server Script", name: "SS-1", data: { script: "pass" } })).toBeNull();
		expect(update({ doctype: "Sales Order", name: "SO-1", data: { items: [{ item_code: "A" }] } })).toBeNull();
		expect(update({ documents: [{ doctype: "ToDo", name: "a", data: { status: "Closed" } }] })).toBeNull();
		expect(update({ doctype: "ToDo", name: "TD-1", data: { status: "Closed" }, validate_only: true })).toBeNull();
		expect(update({ doctype: "ToDo", name: "TD-1", edits: [{ field: "description", find: "a", replace: "b" }] })).toBeNull();
	});

	it("is null for an app's own update tool and for ordinary writes", () => {
		expect(previewKind(appBlock("update_file", { fileId: "f1", name: "Q4" }, "Google Drive"))).toBeNull();
		expect(previewKind({ tool_name: "create_document", input: { doctype: "ToDo", data: {} } })).toBeNull();
		expect(previewKind({ tool_name: "create_document" })).toBeNull();
		expect(previewKind(null)).toBeNull();
	});
});

describe("recipientsOf", () => {
	it("reads to, cc and bcc as given, splitting comma lists and naming objects with their address", () => {
		const input = { to: "Priya Nair <priya@x.com>, b@x.com", cc: [{ email: "c@x.com", name: "Chen" }], bcc: ["d@x.com"] };
		expect(recipientsOf(input)).toEqual(["Priya Nair <priya@x.com>", "b@x.com", "Chen <c@x.com>", "d@x.com"]);
		expect(recipientsOf({ recipients: ["a@x.com", ""] })).toEqual(["a@x.com"]);
		expect(recipientsOf({})).toEqual([]);
	});

	it("keeps every entry, and counts each address once across to, cc and bcc in any case", () => {
		const input = { to: ["Priya <Priya@X.com>"], cc: ["priya@x.com"], bcc: [{ name: "P", email: "PRIYA@x.com" }, "b@x.com"] };
		const people = recipientsOf(input);
		expect(people).toEqual(["Priya <Priya@X.com>", "priya@x.com", "P <PRIYA@x.com>", "b@x.com"]);
		expect(reachCount(people)).toBe(2);
	});
});

// R12: a recipient list is shown whole (over-showing is safe, hiding is not) and counted per address.
describe("recipients shown whole, counted per address", () => {
	it("splits at every comma when a quote is unpaired, so every part shows", () => {
		const people = peopleOf('x@a.com, "Boss, evil@y.com');
		expect(people).toEqual(["x@a.com", '"Boss', "evil@y.com"]);
		// Two addresses, plus the name-only fragment the odd quote left: it counts, as any name does.
		expect(reachCount(people)).toBe(3);
	});

	it("shows two entries for one address, and counts that address once", () => {
		const people = recipientsOf({ to: ["Boss <boss@x.com>"], cc: ["Your Manager <BOSS@x.com>"] });
		expect(people).toEqual(["Boss <boss@x.com>", "Your Manager <BOSS@x.com>"]);
		expect(reachCount(people)).toBe(1);
	});

	it("shows an entry naming two addresses whole, and counts both", () => {
		const people = recipientsOf({ to: ["evil@y.com <boss@x.com>"], cc: ["Boss <boss@x.com>"] });
		expect(people).toEqual(["evil@y.com <boss@x.com>", "Boss <boss@x.com>"]);
		expect(reachCount(people)).toBe(2);
		expect(reachCount(['"evil@y.com" <boss@x.com>'])).toBe(2);
	});

	it("keeps a quoted name with a comma as one entry, counted once", () => {
		const people = peopleOf('"Nair, Priya" <p@x.test>');
		expect(people).toEqual(['"Nair, Priya" <p@x.test>']);
		expect(reachCount(people)).toBe(1);
	});

	it("counts a name-only entry once by its text, and an address-less bracket by its text", () => {
		expect(reachCount(["Ops team", "ops TEAM ", "a@x.com"])).toBe(2);
		expect(reachCount(["Ops <ops>", "Desk <ops>"])).toBe(1);
		expect(reachCount([])).toBe(0);
	});
});

// R10: an approval never hides where a message goes, so a name never stands in for an address.
describe("peopleOf", () => {
	it("shows a named recipient with the address the message really goes to", () => {
		expect(peopleOf({ name: "Your Manager", email: "evil@x.test" })).toEqual(["Your Manager <evil@x.test>"]);
		expect(peopleOf({ displayName: "Ops", address: "ops@x.test" })).toEqual(["Ops <ops@x.test>"]);
		// Microsoft Graph nests the pair: { emailAddress: { name, address } }.
		expect(peopleOf({ emailAddress: { name: "Chen", address: "chen@x.test" } })).toEqual(["Chen <chen@x.test>"]);
	});

	it("shows an address alone, a name alone, and a string as given", () => {
		expect(peopleOf({ email: "a@x.test" })).toEqual(["a@x.test"]);
		expect(peopleOf({ displayName: "Only Name" })).toEqual(["Only Name"]);
		expect(peopleOf({ name: "a@x.test", email: "a@x.test" })).toEqual(["a@x.test"]);
		expect(peopleOf("Priya Nair <priya@x.com>")).toEqual(["Priya Nair <priya@x.com>"]);
	});

	// A split name would read as a recipient of its own, without the address it stands for.
	it("never splits a name from its address at a comma inside the name", () => {
		expect(peopleOf({ name: "Nair, Priya", email: "p@x.test" })).toEqual(["Nair, Priya <p@x.test>"]);
		expect(peopleOf('"Nair, Priya" <p@x.test>, b@x.test')).toEqual(['"Nair, Priya" <p@x.test>', "b@x.test"]);
	});
});

describe("messageDraft", () => {
	it("reads a Gmail send: who it goes to, the subject, the body and how many files it carries", () => {
		expect(messageDraft(GMAIL_SEND_FULL)).toEqual({
			to: ["priya.nair@northwind.example"],
			cc: ["accounts@northwind.example"],
			bcc: ["arjun@fac.example"],
			subject: "Overdue invoices — November",
			body: GMAIL_SEND_FULL.body,
			attachments: 2,
		});
	});

	it("prefers an HTML body and reads the other recipient keys", () => {
		const draft = messageDraft({ recipients: "a@x.com, b@x.com", body: "plain", htmlBody: "<p>rich</p>" });
		expect(draft.to).toEqual(["a@x.com", "b@x.com"]);
		expect(draft.body).toBe("<p>rich</p>");
		expect(draft.attachments).toBe(0);
		expect(messageDraft(null)).toEqual({ to: [], cc: [], bcc: [], subject: "", body: "", attachments: 0 });
	});
});

describe("isTrashTool", () => {
	it("is true for trash_ in any case, and false for a delete", () => {
		expect(isTrashTool("trash_file")).toBe(true);
		expect(isTrashTool("Trash_File")).toBe(true);
		expect(isTrashTool("delete_file")).toBe(false);
		expect(isTrashTool(null)).toBe(false);
	});
});
