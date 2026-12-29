// Every interaction card and both prompts, one section each: `{ id, title, component, props }`.
// `spaOnly` marks what only the chat app renders (PageWritePrompt lives on /pages).
// App logos are https addresses on logos.harness.invalid: the screenshot driver serves them, and a
// browser opened by hand shows each chip's letter instead. "missing.svg" is the 404 case.
import AppConfirmationCard from "@/components/chat/interactions/AppConfirmationCard.vue";
import ApprovalCard from "@/components/chat/interactions/ApprovalCard.vue";
import BatchedApprovalCard from "@/components/chat/interactions/BatchedApprovalCard.vue";
import BuildPlanCard from "@/components/chat/interactions/BuildPlanCard.vue";
import GoLiveCard from "@/components/chat/interactions/GoLiveCard.vue";
import QuestionCard from "@/components/chat/interactions/QuestionCard.vue";
import QuestionGroupCard from "@/components/chat/interactions/QuestionGroupCard.vue";
import PageWritePrompt from "@/components/chat/pages/PageWritePrompt.vue";
import BrowserToolConfirm from "@/widget/panel/BrowserToolConfirm.vue";
import { planBlock } from "@/components/chat/interactions/buildPlan.testdata";
import {
	CALENDAR_CREATE_EVENT,
	DELETE_EVENT_TARGET,
	DELETE_INVOICE,
	GMAIL_SEND_FULL,
	LIVE,
	UPDATE_TODO,
	appBlock,
	managedBlock,
} from "@/components/chat/interactions/preview/previews.testdata";

export const LOGO_HOST = "https://logos.harness.invalid";
const LONG_APP = "Northwind Customer Relationship Management Enterprise Suite";

const pending = (block) => ({ type: "interaction", status: "pending", interactionType: "approval", ...block });
const withIcon = (block, icon) => ({
	...block,
	interrupts: block.interrupts.map((i) => ({ ...i, reason: { ...i.reason, app_icon: `${LOGO_HOST}/${icon}` } })),
});
const connected = (app, tool, input, icon) => pending(withIcon(appBlock(app, tool, input), icon));

// A delete_event with the event AR read of it on the reason.
const deleteRead = (target) => {
	const block = connected("Calendar", "delete_event", { eventId: "e1", calendarId: "primary" }, "gmail.svg");
	return { ...block, interrupts: block.interrupts.map((i) => ({ ...i, reason: { ...i.reason, target } })) };
};

const r2Write = (id, title) =>
	pending({
		id,
		tool_name: "create_document",
		input: { doctype: "Note", data: { title } },
		interrupts: [{ id: `i-${id}`, reason: { type: "approval", level: "R2" } }],
	});
const serverScript = (id, name) => {
	const details = { doctype: "Server Script", name, data: { disabled: 0, script: "frappe.msgprint(1)" } };
	return pending({
		id,
		tool_name: "update_document",
		input: details,
		interrupts: [{ id: `i-${id}`, reason: { type: "approval", tool: "update_document", risk: "customisation", details } }],
	});
};
const question = (id, interactionType, extra = {}) => ({
	type: "interaction",
	id,
	status: "pending",
	interactionType,
	interrupts: [{ id: `i-${id}`, reason: {} }],
	...extra,
});
const confirmation = (extra = {}) => ({
	...question("conf", "single_select"),
	question: "Send this email to Priya Nair?",
	options: ["Allow once", "Don't allow"],
	description: "Gmail asks you to confirm this before it acts.",
	interrupts: [
		{ id: "i-conf", reason: { ar_kind: "app_confirmation", app: "Gmail", app_icon: `${LOGO_HOST}/gmail.svg` } },
	],
	ar_kind: "app_confirmation",
	app: "Gmail",
	allow_label: "Allow once",
	deny_label: "Don't allow",
	...extra,
});
const DATES = ["December 25-26, 2026", "A specific month (25th-26th), please specify which month", "Something else"];

const approval = (id, title, block) => ({ id, title, component: ApprovalCard, props: { block } });
const ask = (id, title, block) => ({ id, title, component: QuestionCard, props: { block, interactionType: block.interactionType } });

export const cardFixtures = [
	approval("site-create", "ApprovalCard: this site's create (site logo, trust checkbox)", pending(managedBlock("create_document", {
		doctype: "Sales Order",
		data: { customer: "Crest Hospitality", delivery_date: "2026-12-15", items: [{ item_code: "SKU-001", qty: 10, rate: 1200 }] },
	}))),
	approval("site-update", "ApprovalCard: update preview (Change it in chat)", pending(managedBlock("update_document", UPDATE_TODO))),
	approval("site-delete", "ApprovalCard: delete (red primary, red risk)", pending(managedBlock("delete_document", DELETE_INVOICE))),
	approval("gmail", "ApprovalCard: connected app with a logo", connected("Gmail", "send_message", GMAIL_SEND_FULL, "gmail.svg")),
	approval("logo-404", "ApprovalCard: logo that 404s (letter fallback)", connected("Google Calendar", "create_event", CALENDAR_CREATE_EVENT, "missing.svg")),
	approval("long-name", "ApprovalCard: long app name", connected(LONG_APP, "create_page", { title: "Q4 notes" }, "gmail.svg")),
	// The live run's connected-app cards (Task 9b), from the calls they made.
	approval("gmail-label", "ApprovalCard: Gmail label_thread (a label the user made)", connected("Gmail", "label_thread", LIVE.labelThread, "gmail.svg")),
	approval("gmail-relabel", "ApprovalCard: Gmail update_message_labels", connected("Gmail", "update_message_labels", { messageId: "m1", addLabelIds: ["STARRED", "Label_8"], removeLabelIds: ["INBOX"] }, "gmail.svg")),
	approval("gmail-trash", "ApprovalCard: Gmail trash_thread (Move to Trash)", connected("Gmail", "trash_thread", LIVE.trashThread, "gmail.svg")),
	approval("gmail-spam", "ApprovalCard: Gmail mark_thread_spam", connected("Gmail", "mark_thread_spam", { threadId: "1a23a0ab2988e1e1" }, "gmail.svg")),
	approval("gmail-update-draft", "ApprovalCard: Gmail update_draft", connected("Gmail", "update_draft", LIVE.updateDraft, "gmail.svg")),
	approval("gmail-forward", "ApprovalCard: Gmail forward with a note", connected("Gmail", "forward", LIVE.forward, "gmail.svg")),
	approval("cal-update", "ApprovalCard: Calendar update_event (padded)", connected("Calendar", "update_event", LIVE.updateEvent, "gmail.svg")),
	approval("cal-delete", "ApprovalCard: Calendar delete_event, event not read", connected("Calendar", "delete_event", LIVE.deleteEvent, "gmail.svg")),
	approval("cal-delete-read", "ApprovalCard: Calendar delete_event", deleteRead(DELETE_EVENT_TARGET)),
	approval("cal-delete-series", "ApprovalCard: Calendar delete_event, a series with guests", deleteRead({ ...DELETE_EVENT_TARGET, summary: "Weekly design review with the whole operations team", guests: true, recurring: true })),
	approval("docs-update", "ApprovalCard: Docs update_doc", connected("Docs", "update_doc", LIVE.updateDoc, "gmail.svg")),
	approval("sheets-update", "ApprovalCard: Sheets update_spreadsheet", connected("Sheets", "update_spreadsheet", LIVE.updateSpreadsheet, "gmail.svg")),
	approval("slides-update", "ApprovalCard: Slides update_presentation", connected("Slides", "update_presentation", LIVE.updatePresentation, "gmail.svg")),
	approval("customisation", "ApprovalCard: customisation (amber risk)", serverScript("cust", "Alpha")),
	approval("decided", "ApprovalCard: decided", { ...pending(managedBlock("create_document", { doctype: "ToDo", data: { description: "Call the bank" } })), id: "dec", decision: { resolution: "approved" } }),
	{ id: "batched", title: "BatchedApprovalCard: two writes", component: BatchedApprovalCard, props: { blocks: [r2Write("ba", "First"), r2Write("bb", "Second")] } },
	{ id: "go-live", title: "GoLiveCard: two switch-ons", component: GoLiveCard, props: { blocks: [serverScript("ga", "Alpha"), serverScript("gb", "Beta")] } },
	{ id: "build-plan", title: "BuildPlanCard", component: BuildPlanCard, props: { block: planBlock() } },
	{ id: "app-confirm", title: "AppConfirmationCard: pending", component: AppConfirmationCard, props: { block: confirmation() } },
	{ id: "app-confirm-bold", title: "AppConfirmationCard: Calendar's message with **bold**", component: AppConfirmationCard, props: { block: confirmation({ id: "conf3", app: "Calendar", question: LIVE.calendarConfirm, interrupts: [{ id: "i-conf3", reason: { ar_kind: "app_confirmation", app: "Calendar", app_icon: `${LOGO_HOST}/gmail.svg` } }] }) } },
	{ id: "app-confirm-decided", title: "AppConfirmationCard: allowed", component: AppConfirmationCard, props: { block: confirmation({ id: "conf2", decision: { response: "Allow once" } }) } },
	ask("single", "QuestionCard: single_select", question("q-single", "single_select", { question: 'Which dates did you mean by "25-26"?', options: DATES })),
	ask("single-decided", "QuestionCard: single_select, decided", question("q-single-d", "single_select", { question: "Which dates?", options: DATES, decision: { response: DATES[0] } })),
	ask("multi", "QuestionCard: multi_select", question("q-multi", "multi_select", { question: "Which columns?", options: ["Customer", "Amount", "Due date"] })),
	ask("multi-decided", "QuestionCard: multi_select, decided", question("q-multi-d", "multi_select", { question: "Which columns?", options: ["Customer", "Amount", "Due date"], decision: { response: ["Customer", "Amount"] } })),
	ask("confirm", "QuestionCard: confirm", question("q-confirm", "confirm", { question: "Include draft invoices?" })),
	ask("confirm-decided", "QuestionCard: confirm, decided Yes", question("q-confirm-d", "confirm", { question: "Include draft invoices?", decision: { response: "yes" } })),
	ask("text", "QuestionCard: text_input", question("q-text", "text_input", { question: "What should the report be called?" })),
	{
		id: "group",
		title: "QuestionGroupCard: three questions",
		component: QuestionGroupCard,
		props: {
			blocks: [
				question("g1", "single_select", { question: "Which company should the report cover?", options: ["Northwind Demo Co", "Southwind Ltd"] }),
				question("g2", "multi_select", { question: "Which columns?", options: ["Customer", "Amount", "Due date"] }),
				question("g3", "confirm", { question: "Include draft invoices?" }),
			],
		},
	},
	{ id: "browser-tool", title: "BrowserToolConfirm (widget, PageDock)", component: BrowserToolConfirm, props: { request: { tool_name: "take_screenshot", description: "Sales Invoice list" } } },
	{
		id: "page-write",
		title: "PageWritePrompt (/pages)",
		spaOnly: true,
		component: PageWritePrompt,
		props: {
			total: 2,
			request: {
				message: "Update the customer's credit limit?",
				note: "The page asks to write these fields.",
				fields: [
					{ name: "credit_limit", value: "50000", before: "20000", status: "changed" },
					{ name: "notes", status: "blanked" },
				],
				trustable: true,
				hiddenChars: false,
			},
		},
	},
];
