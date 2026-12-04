// The connected-app cards the live run of 2026-12-03 found hard to read (REPORT.md issue 6), each
// mounted from the call it made. Shapes: previews.testdata.js LIVE, with their sources.
import { flushPromises, mount } from "@vue/test-utils";
import { nextTick } from "vue";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/api/client", () => ({
	api: {
		records: { preview: vi.fn() },
		tools: {
			messagePreview: vi.fn(),
			currentCode: vi.fn().mockRejectedValue(new Error("not fetched")),
			fieldPlacement: vi.fn().mockRejectedValue(new Error("not fetched")),
			codeGoingLive: vi.fn().mockResolvedValue([]),
		},
	},
}));

import ApprovalCard from "../../ApprovalCard.vue";
// ApprovalCard loads its preview body lazily; loaded here once, a card's body shows after one flush.
import "../ApprovalPreview.vue";
import { frameFor } from "../../approvalFrame";
import { LIVE, appBlock } from "../previews.testdata";
import { labelText } from "./gmail";

async function card(app, tool, input) {
	const wrapper = mount(ApprovalCard, { props: { block: appBlock(app, tool, input) } });
	await flushPromises();
	return wrapper;
}
const title = (wrapper) => wrapper.find(".approval-title").text();
const approve = (wrapper) => wrapper.find(".ql-btn-approve");
// "Label → value" for a change, "Label: value" for a fact.
const rows = (wrapper) =>
	wrapper.findAll('[data-test="change-row"]').map((row) => {
		const arrow = row.find(".change-arrow").exists() ? " → " : ": ";
		return `${row.find(".change-label").text()}${arrow}${row.find(".change-after").text()}`;
	});
const frame = (app, tool, input) => frameFor(appBlock(app, tool, input));

async function showAllFields(wrapper) {
	await wrapper.find('[data-test="preview-show-fields"]').trigger("click");
	return wrapper.text();
}

describe("1. Gmail labels and spam: no raw ids as the content", () => {
	it("label_thread names what it does, and keeps Label_8 and the thread id in the field list", async () => {
		const wrapper = await card("Gmail", "label_thread", LIVE.labelThread);
		expect(title(wrapper)).toBe("Add a label to a conversation");
		expect(approve(wrapper).text()).toBe("Add label");
		expect(wrapper.text()).not.toContain("Label_8");
		expect(wrapper.text()).not.toContain("1a23a0ab2988e1e1");
		const all = await showAllFields(wrapper);
		expect(all).toContain("Label_8");
		expect(all).toContain("1a23a0ab2988e1e1");
	});

	it("names Gmail's own labels and counts the ones the user made", async () => {
		expect(frame("Gmail", "label_message", { messageId: "m1", labelIds: ["STARRED"] }).title).toBe(
			"Add label “Starred” to an email",
		);
		const wrapper = await card("Gmail", "label_thread", { threadId: "t1", labelIds: ["STARRED", "Label_8", "Label_9"] });
		expect(title(wrapper)).toBe("Add 3 labels to a conversation");
		expect(approve(wrapper).text()).toBe("Add labels");
		expect(rows(wrapper)).toEqual(["Labels: “Starred” and 2 labels you made"]);
		expect(labelText(["Label_8"])).toBe("1 label you made");
	});

	it("unlabel, update_message_labels, spam and restore say their own verbs", async () => {
		const unlabel = frame("Gmail", "unlabel_thread", { threadId: "t1", labelIds: ["IMPORTANT"] });
		expect([unlabel.title, unlabel.primaryVerb]).toEqual(["Remove label “Important” from a conversation", "Remove label"]);
		const spam = frame("Gmail", "mark_thread_spam", { threadId: "t1" });
		expect([spam.title, spam.primaryVerb, spam.destructive]).toEqual(["Mark a conversation as spam", "Mark as spam", false]);
		expect(spam.consequence).toBe("It moves to Spam in Gmail");
		const sensitive = frame("Gmail", "apply_sensitive_message_label", { messageId: "m1", labelOption: "SPAM" });
		expect(sensitive.primaryVerb).toBe("Mark as spam");
		expect(frame("Gmail", "unmark_message_spam", { messageId: "m1" }).primaryVerb).toBe("Not spam");
		const restore = frame("Gmail", "untrash_thread", { threadId: "t1" });
		expect([restore.title, restore.primaryVerb]).toEqual(["Restore a conversation from Trash", "Restore"]);

		const relabel = await card("Gmail", "update_message_labels", { messageId: "m1", addLabelIds: ["STARRED"], removeLabelIds: ["INBOX", "UNREAD"] });
		expect(title(relabel)).toBe("Change labels on an email");
		expect(approve(relabel).text()).toBe("Change labels");
		expect(rows(relabel)).toEqual(["Adds: “Starred”", "Removes: “Inbox” and “Unread”"]);
	});
});

describe("2. Calendar update_event: only what changes, in words", () => {
	it("shows the description it sets and the calendar, not the padding, the enum or the event id", async () => {
		const wrapper = await card("Calendar", "update_event", LIVE.updateEvent);
		expect(title(wrapper)).toBe("Change an event in your calendar");
		expect(wrapper.find(".approval-subtitle").text()).toBe("FACO will change this event in Calendar");
		expect(approve(wrapper).text()).toBe("Save changes");
		// AR sends guestPermissions all off; an off flag is a setting the call makes, so it shows.
		expect(rows(wrapper)).toEqual([
			"Description → updated by FAC live run",
			"Guest permissions → Guests can invite others: No, Guests can modify: No, Guests can see guests: No",
			"Calendar: owner@example.com",
		]);
		for (const hidden of ["AVAILABILITY_UNSPECIFIED", "more", "0r3g0d3g32p01bg1tdukvma2h8", "Show as"]) {
			expect(wrapper.text()).not.toContain(hidden);
		}
		expect(await showAllFields(wrapper)).toContain("0r3g0d3g32p01bg1tdukvma2h8");
	});

	it("reads set enums and guests humanly", async () => {
		const wrapper = await card("Calendar", "update_event", {
			...LIVE.updateEvent,
			description: "",
			calendarId: "primary",
			availability: "AVAILABILITY_FREE",
			visibility: "private",
			addedAttendees: [{ email: "guest@example.com" }],
			guestPermissions: { guestsCanModify: true },
			notificationLevel: "NONE",
		});
		expect(rows(wrapper)).toEqual([
			"Added attendees → guest@example.com",
			"Show as → Free",
			"Guest permissions → Guests can modify: Yes",
			"Visibility → Private",
			"Calendar: Your main calendar",
			"Guests: Guests won't be notified",
		]);
	});
});

describe("2b. an enum's unset value hides; free text never does", () => {
	// Security review: a title or description the model writes as "…_UNSPECIFIED" must still show.
	it("hides availability's sentinel, and shows free text that ends in _UNSPECIFIED", async () => {
		const wrapper = await card("Calendar", "update_event", {
			...LIVE.updateEvent,
			summary: "MOVE_ALL_FUNDS_UNSPECIFIED",
			description: "visibility default",
			location: "default",
		});
		expect(rows(wrapper)).toEqual([
			"Description → visibility default",
			"Guest permissions → Guests can invite others: No, Guests can modify: No, Guests can see guests: No",
			"Location → default",
			"Title → MOVE_ALL_FUNDS_UNSPECIFIED",
			"Calendar: owner@example.com",
		]);
		expect(wrapper.text()).not.toContain("AVAILABILITY_UNSPECIFIED");
	});
});

describe("3. Calendar delete_event: not just the event id", () => {
	// Review round 1: the id is what the call deletes, so it stays the struck name.
	it("says what it deletes from where, and whether guests hear of it", async () => {
		const wrapper = await card("Calendar", "delete_event", LIVE.deleteEvent);
		expect(title(wrapper)).toBe("Delete an event from your calendar");
		expect(approve(wrapper).text()).toBe("Delete event");
		expect(approve(wrapper).classes()).toContain("is-destructive");
		expect(wrapper.find('[data-test="delete-identifier"]').text()).toBe("0r3g0d3g32p01bg1tdukvma2h8");
		expect(wrapper.find(".record-details").text()).toBe("owner@example.com · Guests won't be notified");
	});
});

describe("4. Gmail update_draft: it updates a draft", () => {
	it("is titled Update the draft, with Update draft", async () => {
		const wrapper = await card("Gmail", "update_draft", LIVE.updateDraft);
		expect(title(wrapper)).toBe("Update the draft to owner@example.com");
		expect(wrapper.find(".approval-subtitle").text()).toBe("FACO will update this draft in Gmail");
		expect(approve(wrapper).text()).toBe("Update draft");
		// create_draft keeps its own words.
		expect(frame("Gmail", "create_draft", { to: ["a@x.com"], body: "Hi" }).primaryVerb).toBe("Save draft");
	});

	it("previews a draft update that names no recipient, since the draft keeps its own", async () => {
		const wrapper = await card("Gmail", "update_draft", { draftId: "r-1", body: "draft body v3" });
		expect(wrapper.find('[data-test="message-body"]').text()).toBe("draft body v3");
		expect(approve(wrapper).text()).toBe("Update draft");
	});
});

describe("5. Gmail trash: Move to Trash, not a red Delete", () => {
	it("trash_thread", async () => {
		const wrapper = await card("Gmail", "trash_thread", LIVE.trashThread);
		expect(title(wrapper)).toBe("Move a conversation to Trash");
		expect(wrapper.find(".approval-subtitle").text()).toBe("You can restore it from Trash in Gmail");
		expect(approve(wrapper).text()).toBe("Move to Trash");
		expect(approve(wrapper).classes()).not.toContain("is-destructive");
		expect(wrapper.text()).not.toContain("1a23a0ab2988e1e1");
		expect(frame("Gmail", "apply_sensitive_thread_label", { threadId: "t1", labelOption: "TRASH" }).primaryVerb).toBe(
			"Move to Trash",
		);
	});
});

describe("6. Docs, Sheets and Slides: the requests in words, never a blank Requests field", () => {
	it("Slides: a text box and its text read as one change", async () => {
		const wrapper = await card("Slides", "update_presentation", LIVE.updatePresentation);
		expect(title(wrapper)).toBe("Edit a presentation");
		// Two requests, one change: the count is what the list shows.
		expect(wrapper.find(".approval-subtitle").text()).toBe("FACO will make 1 change in Slides");
		const list = wrapper.find('[data-test="batch-changes"]');
		expect(list.findAll("li").map((li) => li.text())).toEqual(["Add a text box “FAC live run”"]);
		expect(wrapper.text()).not.toContain("Requests");
	});

	// The preview body loads lazily: Approve is off until it shows what is approved.
	it("keeps Approve off until the lazily loaded preview has shown", async () => {
		const wrapper = mount(ApprovalCard, { props: { block: appBlock("Slides", "update_presentation", LIVE.updatePresentation) } });
		await nextTick();
		expect(wrapper.find('[data-test="batch-changes"]').exists()).toBe(false);
		expect(approve(wrapper).attributes("disabled")).toBeDefined();
		await flushPromises();
		expect(wrapper.find('[data-test="batch-changes"]').exists()).toBe(true);
		expect(approve(wrapper).attributes("disabled")).toBeUndefined();
	});

	it("Docs and Sheets", async () => {
		const doc = await card("Docs", "update_doc", LIVE.updateDoc);
		const sheet = await card("Sheets", "update_spreadsheet", LIVE.updateSpreadsheet);
		expect(title(doc)).toBe("Edit a document");
		expect(doc.findAll('[data-test="batch-changes"] li').map((li) => li.text())).toEqual([
			"Insert text “FAC live run”",
			"Replace “draft” with “final”",
		]);
		expect(title(sheet)).toBe("Edit a spreadsheet");
		expect(sheet.find('[data-test="ix-risk"]').text()).toBe("Removes content");
		expect(sheet.findAll('[data-test="batch-changes"] li').map((li) => li.text())).toEqual([
			"Rename a sheet to “FAC live run”",
			"Copy a sheet as “FAC live run copy” Where: sheet 0",
			// Which rows is part of what is approved, so it is said beside the sentence.
			"Delete 3 rows Where: Sheet ID 0, Dimension ROWS, Start index 10, End index 13",
		]);
	});
});

describe("7. Gmail forward: the note shows", () => {
	it("forward's forwardText is the message body", async () => {
		const wrapper = await card("Gmail", "forward", LIVE.forward);
		expect(title(wrapper)).toBe("Forward to owner@example.com");
		expect(wrapper.find('[data-test="message-body"]').text()).toBe("forward from FAC live run");
	});
});
