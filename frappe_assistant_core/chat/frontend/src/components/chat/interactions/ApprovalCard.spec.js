import { mount, flushPromises } from "@vue/test-utils";
import { describe, it, expect, vi, beforeEach } from "vitest";

const messagePreview = vi.fn();
const currentCode = vi.fn();
const fieldPlacement = vi.fn();
const codeGoingLive = vi.fn();
const recordPreview = vi.fn();
vi.mock("@/api/client", () => ({
	api: {
		records: { preview: (...a) => recordPreview(...a) },
		tools: {
			messagePreview: (...a) => messagePreview(...a),
			currentCode: (...a) => currentCode(...a),
			fieldPlacement: (...a) => fieldPlacement(...a),
			codeGoingLive: (...a) => codeGoingLive(...a),
		},
	},
}));

import ApprovalCard from "@/components/chat/interactions/ApprovalCard.vue";
// ApprovalCard loads its preview body lazily; loaded here once, a card's body shows after one flush.
import "@/components/chat/interactions/preview/ApprovalPreview.vue";
import CodePreview from "@/components/chat/interactions/CodePreview.vue";
import { Button, Checkbox } from "@/ui/fui";
import { GMAIL_SEND_FULL, INVOICE_RECORD, TODO_RECORD, appBlock } from "@/components/chat/interactions/preview/previews.testdata";

const interrupts = [{ id: "i1", reason: { type: "approval" } }];

function emailBlock(input = {}) {
	return {
		id: "t1",
		tool_name: "send_email",
		input: { recipients: ["a@x.com"], subject: "Hello", message: "Hi there", ...input },
		interrupts,
	};
}

// The decision buttons; "Change it in chat" and "Show all fields" are not decisions.
function buttons(wrapper) {
	return wrapper.findAll(".ix-actions-end button").map((b) => b.text());
}

// The frappe-ui Button whose rendered <button> matches.
const fuiButton = (wrapper, matches) => wrapper.findAllComponents(Button).find(matches);

// A change row as a person reads it: "Status Open → Closed", or "Status → Closed" with no value now.
const rowText = (row) =>
	[".change-label", ".change-before", ".change-arrow", ".change-after"]
		.map((selector) => row.find(selector))
		.filter((part) => part.exists())
		.map((part) => part.text())
		.join(" ");

beforeEach(() => {
	messagePreview.mockReset();
	currentCode.mockReset();
	currentCode.mockRejectedValue(new Error("not fetched"));
	fieldPlacement.mockReset();
	fieldPlacement.mockRejectedValue(new Error("not fetched"));
	codeGoingLive.mockReset();
	codeGoingLive.mockResolvedValue([]);
	recordPreview.mockReset();
	recordPreview.mockRejectedValue(new Error("not fetched"));
});

describe("ApprovalCard for a message tool", () => {
	it("shows the email preview with Don't send, Send email and the don't-ask-again choice", async () => {
		messagePreview.mockResolvedValue({ can_send: true, title: "Send email", sender: "s@x.com", will_email: true });
		const wrapper = mount(ApprovalCard, { props: { block: emailBlock() } });
		await flushPromises();
		expect(messagePreview).toHaveBeenCalledWith("send_email", { message: "Hi there", report: undefined });
		expect(wrapper.findComponent({ name: "MessagePreview" }).exists()).toBe(true);
		expect(wrapper.find(".approval-table").exists()).toBe(false);
		expect(buttons(wrapper)).toEqual(["Don't send", "Send email"]);
		expect(wrapper.find(".trust-choice").text()).toBe("Don't ask again for Send Email");
		expect(wrapper.find('[data-test="change-in-chat"]').exists()).toBe(true);
		await wrapper.find(".ql-btn-approve").trigger("click");
		expect(wrapper.emitted("approve")[0]).toEqual(["t1", [{ interruptId: "i1", response: "approve" }]]);
	});

	it("sends trust when don't-ask-again is ticked", async () => {
		messagePreview.mockResolvedValue({ can_send: true, title: "Send email", sender: "s@x.com", will_email: true });
		const wrapper = mount(ApprovalCard, { props: { block: emailBlock() } });
		await flushPromises();
		await wrapper.find(".trust-choice input").setValue(true);
		await wrapper.find(".ql-btn-approve").trigger("click");
		expect(wrapper.emitted("approve")[0]).toEqual(["t1", [{ interruptId: "i1", response: "trust" }]]);
	});

	it("passes the ticket to the reply preview and labels the button Send reply", async () => {
		messagePreview.mockResolvedValue({
			can_send: true,
			title: "Send reply on 12",
			context: "Wrong tax",
			to: ["c@x.com"],
			subject: "Re: Wrong tax",
			sender: "s@x.com",
			will_email: true,
		});
		const block = { id: "t2", tool_name: "reply_to_helpdesk_ticket", input: { ticket: "12", message: "<p>Hi</p>" }, interrupts };
		const wrapper = mount(ApprovalCard, { props: { block } });
		await flushPromises();
		expect(messagePreview).toHaveBeenCalledWith("reply_to_helpdesk_ticket", { ticket: "12", message: "<p>Hi</p>" });
		expect(wrapper.text()).toContain("Send reply on 12");
		expect(wrapper.text()).toContain("c@x.com");
		expect(wrapper.find(".ql-btn-approve").text()).toBe("Send reply");
	});

	it("keeps Send disabled while the preview loads", () => {
		messagePreview.mockReturnValue(new Promise(() => {}));
		const wrapper = mount(ApprovalCard, { props: { block: emailBlock() } });
		expect(wrapper.find(".ql-btn-approve").attributes("disabled")).toBeDefined();
		expect(wrapper.find(".trust-choice input").attributes("disabled")).toBeDefined();
	});

	it("offers only Don't send when the preview cannot load", async () => {
		messagePreview.mockRejectedValue(new Error("boom"));
		const wrapper = mount(ApprovalCard, { props: { block: emailBlock() } });
		await flushPromises();
		expect(wrapper.text()).toContain("Couldn't load the preview");
		expect(buttons(wrapper)).toEqual(["Don't send"]);
		expect(wrapper.find(".trust-choice").exists()).toBe(false);
	});

	it("shows the reason and only Dismiss when the user cannot send", async () => {
		messagePreview.mockResolvedValue({
			can_send: false,
			reason: "Only Helpdesk agents can send replies.",
			title: "Send reply on 12",
			will_email: true,
		});
		const block = { id: "t3", tool_name: "reply_to_helpdesk_ticket", input: { ticket: "12", message: "x" }, interrupts };
		const wrapper = mount(ApprovalCard, { props: { block } });
		await flushPromises();
		expect(wrapper.text()).toContain("Only Helpdesk agents can send replies.");
		expect(buttons(wrapper)).toEqual(["Dismiss"]);
		expect(wrapper.find(".trust-choice").exists()).toBe(false);
		expect(wrapper.find('[data-test="change-in-chat"]').exists()).toBe(false);
		await wrapper.find("button").trigger("click");
		expect(wrapper.emitted("reject")[0]).toEqual(["t3", [{ interruptId: "i1", response: "rejected" }]]);
	});
});

describe("ApprovalCard for a CRM email", () => {
	const crmBlock = (input) => ({
		id: "t5",
		tool_name: "send_crm_email",
		input: { doctype: "CRM Lead", name: "CRM-LEAD-1", subject: "Hi", message: "Body", ...input },
		interrupts,
	});

	it("uses the recipients the tool call names over the record's email", async () => {
		messagePreview.mockResolvedValue({ can_send: true, title: "Send email on Priya", to: ["lead@x.com"], sender: "s@x.com", will_email: true });
		const wrapper = mount(ApprovalCard, { props: { block: crmBlock({ recipients: ["boss@x.com"] }) } });
		await flushPromises();
		expect(messagePreview).toHaveBeenCalledWith("send_crm_email", { doctype: "CRM Lead", name: "CRM-LEAD-1", message: "Body" });
		expect(wrapper.text()).toContain("boss@x.com");
		expect(wrapper.text()).not.toContain("lead@x.com");
	});

	it("falls back to the record's email when the call names none", async () => {
		messagePreview.mockResolvedValue({ can_send: true, title: "Send email on Priya", to: ["lead@x.com"], sender: "s@x.com", will_email: true });
		const wrapper = mount(ApprovalCard, { props: { block: crmBlock({ recipients: [] }) } });
		await flushPromises();
		expect(wrapper.text()).toContain("lead@x.com");
	});

	it("offers only Dismiss when the email has nobody to go to", async () => {
		messagePreview.mockResolvedValue({ can_send: true, title: "Send email on Priya", to: null, sender: "s@x.com", will_email: true });
		const wrapper = mount(ApprovalCard, { props: { block: crmBlock({ recipients: [] }) } });
		await flushPromises();
		expect(wrapper.text()).toContain("This email has no recipient.");
		expect(buttons(wrapper)).toEqual(["Dismiss"]);
	});
});

describe("ApprovalCard for other tools", () => {
	it("keeps the field table and never fetches a preview", () => {
		const block = { id: "t4", tool_name: "create_document", input: { doctype: "ToDo", description: "x", priority: "High" }, interrupts };
		const wrapper = mount(ApprovalCard, { props: { block } });
		expect(messagePreview).not.toHaveBeenCalled();
		expect(wrapper.find(".approval-table").exists()).toBe(true);
		expect(buttons(wrapper)).toEqual(["Not now", "Approve"]);
		expect(wrapper.find(".trust-choice").exists()).toBe(true);
	});
});

describe("ApprovalCard frame for a connected app", () => {
	const gmailInput = { to: ["priya.nair@northwind.example"], subject: "Overdue invoices", body: "Hi Priya" };
	// AR's reason keys, kept on the block by blockHandlers (AR approval_hook, connected_app_reason_keys).
	const gmailSend = {
		id: "g1",
		tool_name: "gmail_send_message",
		app: "Gmail",
		app_tool: "send_message",
		required: ["to"],
		input: gmailInput,
		interrupts: [{ id: "i1", reason: { type: "approval", app: "Gmail", app_tool: "send_message", required: ["to"] } }],
	};

	it("test_trust_label_for_app_tool: names the app's action and the app", () => {
		const wrapper = mount(ApprovalCard, { props: { block: gmailSend } });
		expect(wrapper.find(".trust-choice").text()).toBe("Don't ask again for Send message in Gmail");
	});

	it("leads with the app chip, the sentence title and the action's own buttons", () => {
		const wrapper = mount(ApprovalCard, { props: { block: gmailSend } });
		expect(wrapper.find('[data-test="ix-app"]').text()).toContain("Gmail");
		expect(wrapper.find(".approval-title").text()).toBe("Send an email to priya.nair@northwind.example");
		expect(wrapper.find('[data-test="ix-risk"]').text()).toBe("Sends to 1 person");
		expect(buttons(wrapper)).toEqual(["Don't send", "Send email"]);
		expect(messagePreview).not.toHaveBeenCalled();
	});

	// An AR before the reason keys: the interrupt names the prefixed tool and nothing about the app.
	it("test_frame_old_ar_has_no_chip: today's title and no chip", () => {
		const oldAr = { id: "g2", tool_name: "gmail_send_message", input: gmailInput, interrupts };
		const wrapper = mount(ApprovalCard, { props: { block: oldAr } });
		expect(wrapper.find('[data-test="ix-app"]').exists()).toBe(false);
		expect(wrapper.find(".approval-title").text()).toBe("Gmail Send Message");
		expect(wrapper.find(".trust-choice").text()).toBe("Don't ask again for Gmail Send Message");
	});

	it("a delete gets the danger button and Keep it", () => {
		const block = { id: "d1", tool_name: "delete_document", input: { doctype: "Sales Invoice", name: "ACC-SINV-1" }, interrupts };
		const wrapper = mount(ApprovalCard, { props: { block } });
		expect(buttons(wrapper)).toEqual(["Keep it", "Delete invoice"]);
		expect(fuiButton(wrapper, (b) => b.classes().includes("ql-btn-approve")).props("theme")).toBe("red");
		expect(wrapper.find(".ix-card").classes()).toContain("ix-destructive");
		expect(wrapper.find('[data-test="ix-app"]').text()).toContain(window.location.hostname);
	});
});

describe("ApprovalCard preview-first bodies", () => {
	const gmailFull = {
		id: "g3",
		tool_name: "gmail_send_message",
		app: "Gmail",
		app_tool: "send_message",
		required: ["to"],
		input: GMAIL_SEND_FULL,
		interrupts: [{ id: "i1", reason: { type: "approval", app: "Gmail", app_tool: "send_message", required: ["to"] } }],
	};
	const invoiceDelete = { id: "d2", tool_name: "delete_document", input: { doctype: "Sales Invoice", name: "ACC-SINV-2026-00412" }, interrupts };

	it("shows the email itself, and the frame counts the same people the envelope names", async () => {
		const wrapper = mount(ApprovalCard, { props: { block: gmailFull } });
		await flushPromises();
		expect(wrapper.findComponent({ name: "MessagePreview" }).exists()).toBe(true);
		expect(wrapper.findAll(".envelope-value").map((v) => v.text())).toHaveLength(3);
		expect(wrapper.find('[data-test="ix-risk"]').text()).toBe("Sends to 3 people");
		expect(wrapper.find(".ix-card").classes()).toContain("ix-preview");
	});

	// Task 8's empty 12px band: ApprovalDetails' wrapper with every row in the title.
	it("shows the record a delete removes instead of an empty field list", async () => {
		recordPreview.mockResolvedValue(INVOICE_RECORD);
		const wrapper = mount(ApprovalCard, { props: { block: invoiceDelete } });
		await flushPromises();
		expect(wrapper.find('[data-test="delete-identifier"]').text()).toBe("ACC-SINV-2026-00412");
		expect(wrapper.find(".approval-details").exists()).toBe(false);
		expect(wrapper.find(".approval-description").exists()).toBe(false);
	});

	it("shows before and after for an update, titled Change", async () => {
		recordPreview.mockResolvedValue(TODO_RECORD);
		const block = { id: "u1", tool_name: "update_document", input: { doctype: "ToDo", name: "TD-1", data: { status: "Closed" } }, interrupts };
		const wrapper = mount(ApprovalCard, { props: { block } });
		await flushPromises();
		expect(wrapper.find(".approval-title").text()).toBe("Change ToDo TD-1");
		expect(rowText(wrapper.find('[data-test="change-row"]'))).toBe("Status Open → Closed");
		expect(wrapper.find(".approval-table").exists()).toBe(false);
	});

	// A card decided while its siblings still wait stays an ApprovalCard (pending, with a decision),
	// and a snapshot of the turn carries that decision onto a fresh block (carryCardDecisions). By
	// then the record may already hold what was approved, or be gone.
	it("a decided update shows what was approved, without asking for the record again", async () => {
		recordPreview.mockResolvedValue({ ...TODO_RECORD, values: { status: "Closed" } });
		const block = {
			id: "u3",
			tool_name: "update_document",
			input: { doctype: "ToDo", name: "TD-1", data: { status: "Closed" } },
			interrupts,
			decision: { resolution: "approved" },
		};
		const wrapper = mount(ApprovalCard, { props: { block } });
		await flushPromises();
		expect(recordPreview).not.toHaveBeenCalled();
		expect(rowText(wrapper.find('[data-test="change-row"]'))).toBe("Status → Closed");
		expect(wrapper.find(".change-same").exists()).toBe(false);
	});

	it("a decided delete names its record, without asking for it again", async () => {
		recordPreview.mockResolvedValue(INVOICE_RECORD);
		const wrapper = mount(ApprovalCard, { props: { block: { ...invoiceDelete, decision: { resolution: "approved" } } } });
		await flushPromises();
		expect(recordPreview).not.toHaveBeenCalled();
		expect(wrapper.find('[data-test="delete-identifier"]').text()).toBe("ACC-SINV-2026-00412");
		expect(wrapper.find(".record-details").text()).toBe("Sales Invoice");
	});

	it("keeps the full field list for an update the preview can't show whole", () => {
		const block = { id: "u2", tool_name: "update_document", input: { doctype: "Server Script", name: "SS-1", data: { script: "pass" } }, interrupts };
		const wrapper = mount(ApprovalCard, { props: { block } });
		expect(wrapper.find('[data-test="update-preview"]').exists()).toBe(false);
		expect(wrapper.find(".code-preview").exists()).toBe(true);
		expect(wrapper.find(".ix-card").classes()).not.toContain("ix-preview");
		expect(wrapper.find('[data-test="change-in-chat"]').exists()).toBe(false);
	});

	it("offers Change it in chat beside the trust toggle, and asks for the composer", async () => {
		const wrapper = mount(ApprovalCard, { props: { block: gmailFull } });
		const start = wrapper.find(".ix-actions-start");
		const link = start.find('[data-test="change-in-chat"]');
		expect(link.text()).toBe("Change it in chat");
		expect(start.find(".trust-choice").exists()).toBe(true);
		await link.trigger("click");
		expect(wrapper.emitted("ask-for-changes")).toHaveLength(1);
		expect(wrapper.emitted("approve")).toBeUndefined();
		expect(wrapper.emitted("reject")).toBeUndefined();
	});

	it("drops the link once the card is decided, and never shows it on a ledger card", () => {
		const decided = mount(ApprovalCard, { props: { block: { ...gmailFull, decision: { resolution: "approved" } } } });
		expect(decided.find('[data-test="change-in-chat"]').exists()).toBe(false);
		const todo = { id: "t9", tool_name: "create_document", input: { doctype: "ToDo", data: { description: "x" } }, interrupts };
		expect(mount(ApprovalCard, { props: { block: todo } }).find('[data-test="change-in-chat"]').exists()).toBe(false);
	});
});

describe("ApprovalCard for an import's start", () => {
	// #34545: the card listed "Validated Fingerprint: b801d68f2bf0" among the fields (test.local)
	it("shows no fingerprint, even with every field open", async () => {
		const input = {
			doctype: "Customer",
			file_name: "UI_Test_Customers.csv",
			import_type: "Insert New Records",
			rows: 3,
			submit_after_import: false,
			validated_fingerprint: "b801d68f2bf0",
		};
		const wrapper = mount(ApprovalCard, { props: { block: { id: "s1", tool_name: "start_import", input, interrupts } } });
		const toggle = wrapper.find(".field-toggle");
		if (toggle.exists()) await toggle.trigger("click");

		expect(wrapper.text()).not.toContain("Fingerprint");
		expect(wrapper.text()).not.toContain("b801d68f2bf0");
	});
});

describe("ApprovalCard for a migration plan's run", () => {
	// #34547: the card read "Decisions: 2 items", behind "+ 2 more", though the user approves them
	it("lists every decision as a line, in sight", () => {
		const decisions = ["Create GST HSN Code 82041100.", "Rows that still fail when their file comes up: the plan stops."];
		const input = { plan: "IMP-1", files: 3, rows: 11, masters: 1, cut_off: "", decisions };
		const block = { id: "t9", tool_name: "run_migration_plan", input, interrupts };
		const wrapper = mount(ApprovalCard, { props: { block } });

		expect(wrapper.findAll(".value-lines li").map((li) => li.text())).toEqual(decisions);
		expect(wrapper.text()).not.toContain("2 items");
	});
});

describe("ApprovalCard for customisations", () => {
	const lines = (n) => Array.from({ length: n }, (_, i) => `line_${i} = ${i}`).join("\n");
	const scriptBlock = (data, tool = "create_document") => ({
		id: "t6",
		tool_name: tool,
		input: { doctype: "Server Script", ...(tool === "update_document" ? { name: "SS-1" } : {}), data },
		interrupts,
	});

	it("renders a 400-line script in full inside a scrolling block", () => {
		const wrapper = mount(ApprovalCard, { props: { block: scriptBlock({ script: lines(400) }) } });
		const text = wrapper.find(".code-preview pre").text();
		expect(text).toContain("line_0 = 0");
		expect(text).toContain("line_399 = 399");
		expect(wrapper.find(".code-scroll").exists()).toBe(true);
	});

	it("never hides code rows behind show all", () => {
		const data = { a: "1", b: "2", c: "3", d: "4", e: "5", f: "6", script: "print(1)" };
		const wrapper = mount(ApprovalCard, { props: { block: scriptBlock(data) } });
		expect(wrapper.find(".code-preview").exists()).toBe(true);
		expect(wrapper.find(".field-toggle").exists()).toBe(true);
		expect(wrapper.find(".field-toggle").text()).toContain("Show all fields");
	});

	it("renders child table rows as a table", () => {
		const transitions = [
			{ name: "x1", idx: 1, state: "Draft", action: "Submit", next_state: "Pending" },
			{ name: "x2", idx: 2, state: "Pending", action: "Approve", next_state: "Approved" },
		];
		const block = { id: "t7", tool_name: "create_document", input: { doctype: "Workflow", data: { transitions } }, interrupts };
		const wrapper = mount(ApprovalCard, { props: { block } });
		const table = wrapper.find("table.child-table");
		expect(table.exists()).toBe(true);
		const text = table.text();
		for (const v of ["Draft", "Submit", "Pending", "Approve", "Approved"]) expect(text).toContain(v);
		expect(table.findAll("tbody tr")).toHaveLength(2);
		expect(text).not.toContain("x1");
	});

	it("shows a transition's condition as code below the table, not in it", () => {
		const transitions = [
			{ state: "Draft", action: "Submit", next_state: "Pending" },
			{ state: "Pending", action: "Approve", next_state: "Approved", condition: "doc.grand_total < 1000" },
		];
		const block = { id: "t7", tool_name: "update_document", input: { doctype: "Workflow", name: "PO", data: { transitions } }, interrupts };
		const wrapper = mount(ApprovalCard, { props: { block } });
		const headers = wrapper.findAll("table.child-table th").map((th) => th.text());
		expect(headers).not.toContain("Condition");
		const code = wrapper.findAllComponents(CodePreview);
		expect(code).toHaveLength(1);
		expect(code[0].props("label")).toBe("Transitions, row 2: Condition");
		expect(code[0].props("code")).toBe("doc.grand_total < 1000");
		expect(code[0].props("language")).toBe("python");
	});

	it("shows a notification recipient's cc, bcc and condition as code", () => {
		const recipients = [{ receiver_by_role: "Accounts Manager", cc: "{{ doc.owner }}", bcc: "", condition: "doc.priority == 'High'" }];
		const block = { id: "t7", tool_name: "update_document", input: { doctype: "Notification", name: "N", data: { recipients } }, interrupts };
		const wrapper = mount(ApprovalCard, { props: { block } });
		const code = wrapper.findAllComponents(CodePreview).map((c) => [c.props("label"), c.props("language")]);
		expect(code).toEqual([
			["Recipients, row 1: Condition", "python"],
			["Recipients, row 1: CC", "django"],
		]);
		expect(wrapper.find("table.child-table").text()).toContain("Accounts Manager");
	});

	it("shows a print format's raw commands and layout as code", () => {
		const data = { raw_printing: 1, raw_commands: "^XA^FD{{ doc.name }}^XZ", format_data: "[]" };
		const block = { id: "t7", tool_name: "create_document", input: { doctype: "Print Format", data }, interrupts };
		const wrapper = mount(ApprovalCard, { props: { block } });
		const code = wrapper.findAllComponents(CodePreview).map((c) => [c.props("label"), c.props("language")]);
		expect(code).toEqual([
			["Raw commands", "django"],
			["Format data", "json"],
		]);
	});

	it("shows ten child rows and opens the rest on request", async () => {
		const rows = Array.from({ length: 13 }, (_, i) => ({ state: `S${i}` }));
		const block = { id: "t8", tool_name: "create_document", input: { doctype: "Workflow", data: { states: rows } }, interrupts };
		const wrapper = mount(ApprovalCard, { props: { block } });
		expect(wrapper.findAll("table.child-table tbody tr")).toHaveLength(10);
		const toggle = wrapper.find("button.child-rows-toggle");
		expect(toggle.text()).toBe("Show all 13 rows");
		await toggle.trigger("click");
		expect(wrapper.findAll("table.child-table tbody tr")).toHaveLength(13);
		expect(wrapper.find("table.child-table").text()).toContain("S12");
	});

	it("opens long non-code text in full instead of cutting it at 120", async () => {
		const description = "x".repeat(299) + "Z";
		const block = { id: "t9", tool_name: "create_document", input: { doctype: "ToDo", description }, interrupts };
		const wrapper = mount(ApprovalCard, { props: { block } });
		expect(wrapper.find(".code-preview").exists()).toBe(false);
		const value = () => wrapper.findAll(".field-value").find((v) => v.text().startsWith("xxx"));
		expect(value().text()).toContain("x".repeat(120) + "…");
		expect(value().text()).not.toContain("Z");
		await value().find("button.value-toggle").trigger("click");
		expect(value().find(".value-full").text()).toBe(description);
	});

	it("update card shows a line diff of old vs new code", async () => {
		currentCode.mockReset();
		currentCode.mockResolvedValue({ script: "a\nold\nc" });
		const wrapper = mount(ApprovalCard, {
			props: { block: scriptBlock({ script: "a\nnew\nc" }, "update_document") },
		});
		await flushPromises();
		expect(currentCode).toHaveBeenCalledWith("Server Script", "SS-1", ["script"]);
		expect(wrapper.find(".diff-del").text()).toContain("old");
		expect(wrapper.find(".diff-add").text()).toContain("new");
	});

	it("update card with edits diffs stored code against the edited code", async () => {
		currentCode.mockReset();
		currentCode.mockResolvedValue({ script: "a\nold\nc" });
		const block = scriptBlock({}, "update_document");
		block.input = { doctype: "Server Script", name: "SS-1", edits: [{ field: "script", find: "old", replace: "new" }] };
		const wrapper = mount(ApprovalCard, { props: { block } });
		await flushPromises();
		expect(currentCode).toHaveBeenCalledWith("Server Script", "SS-1", ["script"]);
		expect(wrapper.find(".diff-del").text()).toContain("old");
		expect(wrapper.find(".diff-add").text()).toContain("new");
		expect(wrapper.find("[data-test=edits-notice]").exists()).toBe(false);
		expect(wrapper.find("[data-test=raw-edits]").exists()).toBe(false);
	});

	it("shows the edits raw with a notice when they do not apply", async () => {
		currentCode.mockReset();
		currentCode.mockResolvedValue({ script: "a\nb" });
		const block = scriptBlock({}, "update_document");
		block.input = { doctype: "Server Script", name: "SS-1", edits: [{ field: "script", find: "zz", replace: "yy" }] };
		const wrapper = mount(ApprovalCard, { props: { block } });
		await flushPromises();
		expect(wrapper.find("[data-test=edits-notice]").text()).toBe(
			"These edits could not be applied to the stored text, so they are shown as sent.",
		);
		const raw = wrapper.find("[data-test=raw-edits]").text();
		expect(raw).toContain("zz");
		expect(raw).toContain("yy");
		expect(wrapper.find(".diff-add").exists()).toBe(false);
	});

	it("diff falls back to new code when the current value cannot be fetched", async () => {
		currentCode.mockReset();
		currentCode.mockRejectedValue(new Error("denied"));
		const wrapper = mount(ApprovalCard, {
			props: { block: scriptBlock({ script: "a\nnew\nc" }, "update_document") },
		});
		await flushPromises();
		expect(wrapper.find(".diff-add").exists()).toBe(false);
		expect(wrapper.find(".code-preview pre").text()).toContain("new");
	});

	it("does not fetch current code for a create", async () => {
		mount(ApprovalCard, { props: { block: scriptBlock({ script: "x" }) } });
		await flushPromises();
		expect(currentCode).not.toHaveBeenCalled();
	});
});

describe("ApprovalCard switching code on", () => {
	const switchBlock = (doctype, data, name = "REC-1") => ({
		id: "t10",
		tool_name: "update_document",
		input: { doctype, name, data },
		interrupts,
	});
	const goesLive = (wrapper) => wrapper.find('[data-test="goes-live"]');

	it("Client Script switched on: fetches the stored script and shows it as going live", async () => {
		currentCode.mockReset();
		currentCode.mockResolvedValue({ script: "frappe.ui.form.on('Lead', {})" });
		const wrapper = mount(ApprovalCard, { props: { block: switchBlock("Client Script", { enabled: 1 }) } });
		await flushPromises();
		expect(currentCode).toHaveBeenCalledWith("Client Script", "REC-1", ["script"]);
		expect(goesLive(wrapper).text()).toBe("This goes live");
		expect(wrapper.find(".code-preview pre").text()).toContain("frappe.ui.form.on('Lead', {})");
		expect(wrapper.find(".diff-add").exists()).toBe(false);
	});

	it("Server Script switched on with disabled 0: shows the stored script as going live", async () => {
		currentCode.mockReset();
		currentCode.mockResolvedValue({ script: "frappe.db.delete('ToDo')" });
		const wrapper = mount(ApprovalCard, { props: { block: switchBlock("Server Script", { disabled: "0" }) } });
		await flushPromises();
		expect(currentCode).toHaveBeenCalledWith("Server Script", "REC-1", ["script"]);
		expect(goesLive(wrapper).text()).toBe("This goes live");
		expect(wrapper.find(".code-preview pre").text()).toContain("frappe.db.delete('ToDo')");
	});

	// A second FAC connection (Prod ERP) sends its own update_document; AR names it by app_tool.
	it("a second FAC connection's switch-on never fetches or shows this site's code, nor says this site", async () => {
		currentCode.mockReset();
		currentCode.mockResolvedValue({ script: "frappe.db.delete('ToDo')" });
		const block = appBlock("Prod ERP", "update_document", {
			doctype: "Server Script",
			name: "Auto Assign",
			data: { disabled: 0 },
		});
		const wrapper = mount(ApprovalCard, { props: { block } });
		await flushPromises();
		expect(currentCode).not.toHaveBeenCalled();
		expect(codeGoingLive).not.toHaveBeenCalled();
		expect(wrapper.text()).not.toContain("frappe.db.delete");
		expect(wrapper.text()).not.toContain("this site");
		expect(wrapper.text()).toContain("Changes how Prod ERP behaves for everyone there");
		expect(wrapper.find('[data-test="goes-live-remote"]').text()).toBe(
			"The code this switches on is stored on Prod ERP; FACO can't show it here.",
		);
		const approve = fuiButton(wrapper, (b) => b.text() === "Save changes");
		expect(approve.attributes("disabled")).toBeUndefined();
	});

	it("a second FAC connection's dormant DocType opening does not ask this site for code", async () => {
		const block = appBlock("Prod ERP", "update_document", {
			doctype: "DocType",
			name: "Site Visit",
			data: { permissions: [{ role: "All", read: 1 }] },
		});
		mount(ApprovalCard, { props: { block } });
		await flushPromises();
		expect(codeGoingLive).not.toHaveBeenCalled();
	});

	it("Notification switched on: shows its stored condition and message", async () => {
		currentCode.mockReset();
		currentCode.mockResolvedValue({ condition: "doc.grand_total > 0", message: "<p>Hi {{ doc.name }}</p>" });
		const wrapper = mount(ApprovalCard, { props: { block: switchBlock("Notification", { enabled: true }) } });
		await flushPromises();
		expect(currentCode).toHaveBeenCalledWith("Notification", "REC-1", ["subject", "condition", "message"]);
		const text = wrapper.findAll(".code-preview pre").map((p) => p.text()).join("\n");
		expect(text).toContain("doc.grand_total > 0");
		expect(text).toContain("Hi {{ doc.name }}");
	});

	it("FAC Page published: shows its stored html, script and style as going live", async () => {
		currentCode.mockReset();
		currentCode.mockResolvedValue({ html: "<div id='planner'></div>", script: "renderPlanner()", style: ".planner { gap: 8px; }" });
		const wrapper = mount(ApprovalCard, { props: { block: switchBlock("FAC Page", { published: 1 }, "team-planner") } });
		await flushPromises();
		expect(currentCode).toHaveBeenCalledWith("FAC Page", "team-planner", ["html", "script", "style", "roles"]);
		expect(goesLive(wrapper).text()).toBe("This goes live");
		const text = wrapper.findAll(".code-preview pre").map((p) => p.text()).join("\n");
		expect(text).toContain("<div id='planner'></div>");
		expect(text).toContain("renderPlanner()");
		expect(text).toContain(".planner { gap: 8px; }");
	});

	const preview = (wrapper, label) => wrapper.findAllComponents(CodePreview).find((c) => c.props("label") === label);

	const publish = async (roles) => {
		currentCode.mockReset();
		currentCode.mockResolvedValue({ html: "<p>x</p>", script: "", style: "", roles });
		const wrapper = mount(ApprovalCard, { props: { block: switchBlock("FAC Page", { published: 1 }, "team-planner") } });
		await flushPromises();
		return wrapper;
	};
	const audience = (wrapper) => wrapper.find('[data-test="goes-live-audience"]');
	const roles = (wrapper) => audience(wrapper).findAll(".role-chip").map((chip) => chip.text());
	const everyone = (wrapper) => wrapper.find('[data-test="goes-live-everyone"]');

	it("FAC Page published: says which roles it goes live to", async () => {
		const wrapper = await publish(["Sales User", "Report Manager"]);
		expect(audience(wrapper).find(".goes-live-label").text()).toBe("Goes live to");
		expect(roles(wrapper)).toEqual(["Sales User", "Report Manager"]);
		expect(everyone(wrapper).exists()).toBe(false);
	});

	it("FAC Page published with no code and no roles: says (empty) and raises no load error", async () => {
		currentCode.mockReset();
		currentCode.mockResolvedValue({ html: "", script: "", style: "", roles: [] });
		const empty = mount(ApprovalCard, { props: { block: switchBlock("FAC Page", { published: 1 }, "team-planner") } });
		await flushPromises();
		expect(empty.find('[data-test="goes-live-empty"]').text()).toBe("(empty)");
		expect(empty.find('[data-test="goes-live-missing"]').exists()).toBe(false);
		expect(roles(empty)).toEqual(["System Managers only"]);
	});

	it("FAC Page published with no roles: says System Managers only", async () => {
		const wrapper = await publish([]);
		expect(roles(wrapper)).toEqual(["System Managers only"]);
	});

	it.each([["All"], ["Guest"]])("FAC Page published to %s: names it and warns it reaches every user", async (role) => {
		const wrapper = await publish(["Sales User", role]);
		expect(roles(wrapper)).toEqual(["Sales User", role]);
		expect(everyone(wrapper).text()).toBe("All and Guest include every user who can log in.");
	});

	it("an update that also sets the roles shows them as the change, not the stored ones", async () => {
		currentCode.mockReset();
		currentCode.mockResolvedValue({ html: "", script: "", style: "", roles: [] });
		const wrapper = mount(ApprovalCard, {
			props: { block: switchBlock("FAC Page", { published: 1, roles: [{ role: "Sales User" }] }, "team-planner") },
		});
		await flushPromises();
		expect(audience(wrapper).exists()).toBe(false);
		expect(wrapper.text()).toContain("Sales User");
	});

	it("FAC Page style change: shows style as a diffed CSS code block, not a plain field", async () => {
		currentCode.mockReset();
		currentCode.mockResolvedValue({ style: ".a {}\n.old {}" });
		const wrapper = mount(ApprovalCard, {
			props: { block: switchBlock("FAC Page", { style: ".a {}\n.new {}" }, "team-planner") },
		});
		await flushPromises();
		expect(currentCode).toHaveBeenCalledWith("FAC Page", "team-planner", ["style"]);
		expect(preview(wrapper, "Style").props("language")).toBe("css");
		expect(wrapper.find(".diff-del").text()).toContain(".old {}");
		expect(wrapper.find(".diff-add").text()).toContain(".new {}");
		expect(wrapper.findAll(".field-key").map((k) => k.text())).not.toContain("Style");
	});

	it("FAC Page published with a style change: diffs the style and shows the stored html and script", async () => {
		currentCode.mockReset();
		currentCode.mockResolvedValue({ style: ".old {}", html: "<div id='planner'></div>", script: "renderPlanner()" });
		const wrapper = mount(ApprovalCard, {
			props: { block: switchBlock("FAC Page", { published: 1, style: ".new {}" }, "team-planner") },
		});
		await flushPromises();
		expect(currentCode).toHaveBeenCalledWith("FAC Page", "team-planner", ["style", "html", "script", "roles"]);
		expect(goesLive(wrapper).text()).toBe("This goes live");
		expect(wrapper.find(".diff-del").text()).toContain(".old {}");
		expect(wrapper.find(".diff-add").text()).toContain(".new {}");
		const text = wrapper.findAll(".code-preview pre").map((p) => p.text()).join("\n");
		expect(text).toContain("<div id='planner'></div>");
		expect(text).toContain("renderPlanner()");
	});

	it("style on any other doctype stays a plain field", async () => {
		const wrapper = mount(ApprovalCard, { props: { block: switchBlock("Web Page", { style: ".x {}" }) } });
		await flushPromises();
		expect(preview(wrapper, "Style")).toBeUndefined();
		expect(currentCode).not.toHaveBeenCalled();
	});

	it("switch on that also changes the code keeps the diff and still says it goes live", async () => {
		currentCode.mockReset();
		currentCode.mockResolvedValue({ script: "a\nold\nc" });
		const wrapper = mount(ApprovalCard, {
			props: { block: switchBlock("Server Script", { disabled: 0, script: "a\nnew\nc" }) },
		});
		await flushPromises();
		expect(currentCode).toHaveBeenCalledWith("Server Script", "REC-1", ["script"]);
		expect(goesLive(wrapper).text()).toBe("This goes live");
		expect(wrapper.findAll(".code-preview")).toHaveLength(1);
		expect(wrapper.find(".diff-del").text()).toContain("old");
		expect(wrapper.find(".diff-add").text()).toContain("new");
	});

	it("says the code could not be loaded when the stored code cannot be fetched", async () => {
		currentCode.mockReset();
		currentCode.mockRejectedValue(new Error("denied"));
		const wrapper = mount(ApprovalCard, { props: { block: switchBlock("Client Script", { enabled: "1" }) } });
		await flushPromises();
		expect(goesLive(wrapper).text()).toBe("This goes live");
		expect(wrapper.find('[data-test="goes-live-missing"]').text()).toBe(
			"Couldn't load the code that goes live. Check it in Desk before approving.",
		);
	});

	it("keeps Approve disabled while the code that goes live loads", async () => {
		let resolve;
		currentCode.mockReset();
		currentCode.mockReturnValue(new Promise((r) => (resolve = r)));
		const wrapper = mount(ApprovalCard, { props: { block: switchBlock("Client Script", { enabled: 1 }) } });
		await flushPromises();
		expect(wrapper.find('[data-test="goes-live-loading"]').text()).toBe("Loading the code that goes live…");
		expect(wrapper.find(".ql-btn-approve").attributes("disabled")).toBeDefined();
		resolve({ script: "console.log(1)" });
		await flushPromises();
		expect(wrapper.find('[data-test="goes-live-loading"]').exists()).toBe(false);
		expect(wrapper.find(".ql-btn-approve").attributes("disabled")).toBeUndefined();
	});

	it("leaves Approve enabled beside the notice when the stored code cannot be fetched", async () => {
		currentCode.mockReset();
		currentCode.mockRejectedValue(new Error("denied"));
		const wrapper = mount(ApprovalCard, { props: { block: switchBlock("Server Script", { disabled: 0 }) } });
		await flushPromises();
		expect(wrapper.find('[data-test="goes-live-missing"]').exists()).toBe(true);
		expect(wrapper.find(".ql-btn-approve").attributes("disabled")).toBeUndefined();
	});

	it("Notification switched on: shows its stored subject", async () => {
		currentCode.mockReset();
		currentCode.mockResolvedValue({ subject: "Order {{ doc.name }} approved", condition: "", message: "" });
		const wrapper = mount(ApprovalCard, { props: { block: switchBlock("Notification", { enabled: 1 }) } });
		await flushPromises();
		expect(currentCode).toHaveBeenCalledWith("Notification", "REC-1", ["subject", "condition", "message"]);
		expect(wrapper.find(".code-preview pre").text()).toContain("Order {{ doc.name }} approved");
	});

	it.each([[""], [null], [" 0 "], [0.4], ["1abc"], ["Infinity"]])("Server Script disabled %j is not canonical, so the card shows the code", async (value) => {
		currentCode.mockReset();
		currentCode.mockResolvedValue({ script: "x = 1" });
		const wrapper = mount(ApprovalCard, { props: { block: switchBlock("Server Script", { disabled: value }) } });
		await flushPromises();
		expect(currentCode).toHaveBeenCalledWith("Server Script", "REC-1", ["script"]);
		expect(goesLive(wrapper).exists()).toBe(true);
	});

	it.each([["2"], [" 1 "], ["1.5"], [" 0 "], ["abc"]])("Client Script enabled %j is not canonical, so the card shows the code", async (value) => {
		currentCode.mockReset();
		currentCode.mockResolvedValue({ script: "x" });
		const wrapper = mount(ApprovalCard, { props: { block: switchBlock("Client Script", { enabled: value }) } });
		await flushPromises();
		expect(goesLive(wrapper).exists()).toBe(true);
	});

	it("says (empty) when every stored field that goes live is empty", async () => {
		currentCode.mockReset();
		currentCode.mockResolvedValue({ script: "" });
		const wrapper = mount(ApprovalCard, { props: { block: switchBlock("Client Script", { enabled: 1 }) } });
		await flushPromises();
		expect(wrapper.find('[data-test="goes-live-empty"]').text()).toBe("(empty)");
		expect(wrapper.find(".code-preview").exists()).toBe(false);
	});

	it("an update that does not switch on makes no extra fetch and shows no go-live label", async () => {
		currentCode.mockReset();
		currentCode.mockResolvedValue({});
		for (const block of [
			switchBlock("Client Script", { enabled: 0 }),
			switchBlock("Server Script", { disabled: 1 }),
			switchBlock("Notification", { enabled: "0" }),
			switchBlock("Server Script", { disabled: "1" }),
			switchBlock("Server Script", { disabled: true }),
			switchBlock("Client Script", { enabled: false }),
			switchBlock("FAC Page", { published: 0 }),
			switchBlock("FAC Page", { title: "Planner" }),
			switchBlock("Server Script", { script_type: "API" }),
			switchBlock("Client Script", { dt: "Lead" }),
			switchBlock("ToDo", { enabled: 1 }),
		]) {
			const wrapper = mount(ApprovalCard, { props: { block } });
			await flushPromises();
			expect(goesLive(wrapper).exists()).toBe(false);
		}
		expect(currentCode).not.toHaveBeenCalled();
	});
});

describe("ApprovalCard plain-language copy and trust", () => {
	const customisationInterrupts = [{ id: "i1", reason: { risk: "customisation" } }];

	it("server script card says when the code runs", () => {
		const data = { script_type: "DocType Event", reference_doctype: "Sales Invoice", doctype_event: "Before Submit", script: "x" };
		const block = { id: "c1", tool_name: "create_document", input: { doctype: "Server Script", data }, interrupts };
		const wrapper = mount(ApprovalCard, { props: { block } });
		expect(wrapper.find(".approval-subtitle").text()).toBe("This code will run every time someone submits a Sales Invoice");
	});

	it("update card for a Server Script with no event says what it changes, not the generic ERP line", () => {
		const input = { doctype: "Server Script", name: "SS-1", data: { disabled: 1 } };
		const wrapper = mount(ApprovalCard, { props: { block: { id: "c4", tool_name: "update_document", input, interrupts } } });
		expect(wrapper.find(".approval-subtitle").text()).toBe("Changes server code that runs on this site");
	});

	it("Workflow State create says it changes how records are approved", () => {
		const input = { doctype: "Workflow State", data: { workflow_state_name: "Pending" } };
		const wrapper = mount(ApprovalCard, { props: { block: { id: "c5", tool_name: "create_document", input, interrupts } } });
		expect(wrapper.find(".approval-subtitle").text()).toBe("Changes how records are approved for everyone");
	});

	it("rename update card flags the rename and does not list it as a change", () => {
		const input = { doctype: "Server Script", name: "Old Script", data: { name: "New Script", script: "pass" } };
		const wrapper = mount(ApprovalCard, { props: { block: { id: "c6", tool_name: "update_document", input, interrupts } } });
		// The title names the record ("Change Server Script Old Script"), so no rows repeat it.
		expect(wrapper.find(".approval-title").text()).toBe("Change Server Script Old Script");
		expect(wrapper.findAll(".field-key").map((k) => k.text())).toEqual([]);
		expect(wrapper.text()).not.toContain("New Script");
		expect(wrapper.find("[data-test='rename-notice']").text()).toBe(
			"Renaming isn't possible here. Only the other changes will be saved.",
		);
	});

	it.each([
		["new_name inside data", { doctype: "Role", name: "A", data: { new_name: "B", desk_access: 1 } }],
		["rename inside data", { doctype: "Role", name: "A", data: { rename: "B", desk_access: 1 } }],
		["top-level new_name", { doctype: "Role", name: "A", new_name: "B", data: { desk_access: 1 } }],
	])("flags a rename sent as %s on a prefixed update tool", (_label, input) => {
		const wrapper = mount(ApprovalCard, { props: { block: { id: "c7", tool_name: "erp_update_document", input, interrupts } } });
		expect(wrapper.find("[data-test='rename-notice']").exists()).toBe(true);
		expect(wrapper.findAll(".field-key").map((k) => k.text())).toEqual(["Desk access"]);
	});

	it("shows no rename notice when the update restates the same name or does not rename", () => {
		const input = { doctype: "Role", name: "A", data: { name: "A", desk_access: 1 } };
		const wrapper = mount(ApprovalCard, { props: { block: { id: "c8", tool_name: "update_document", input, interrupts } } });
		expect(wrapper.find("[data-test='rename-notice']").exists()).toBe(false);
	});

	it("trust checkbox hidden for customisation risk", () => {
		const block = { id: "c2", tool_name: "create_document", input: { doctype: "Server Script", data: { script: "x" } }, interrupts: customisationInterrupts };
		const wrapper = mount(ApprovalCard, { props: { block } });
		expect(wrapper.find(".trust-choice").exists()).toBe(false);
		expect(wrapper.text()).not.toContain("Don't ask again");
		expect(wrapper.find(".ql-btn-approve").text()).toBe("Approve");
	});

	it("trust checkbox shown otherwise", () => {
		const block = { id: "c3", tool_name: "create_document", input: { doctype: "ToDo", data: {} }, interrupts: [{ id: "i1", reason: { risk: "other" } }] };
		const wrapper = mount(ApprovalCard, { props: { block } });
		expect(wrapper.find(".trust-choice").text()).toBe("Don't ask again when FACO creates records");
	});

	// AR's "always" never allows R3, so offering it would be a promise the server breaks.
	it("an R3 card never offers don't-ask-again", async () => {
		const interrupts = [{ id: "i1", reason: { type: "approval", level: "R3" } }];
		const block = { id: "c4", tool_name: "delete_document", input: { doctype: "ToDo", name: "TD-1" }, interrupts };
		const wrapper = mount(ApprovalCard, { props: { block } });
		await flushPromises();
		expect(wrapper.find(".trust-choice").exists()).toBe(false);
		expect(wrapper.text()).not.toContain("Don't ask again");
		await wrapper.find(".ql-btn-approve").trigger("click");
		expect(wrapper.emitted("approve")[0]).toEqual(["c4", [{ interruptId: "i1", response: "approve" }]]);
	});

	it("an R2 card still offers don't-ask-again", () => {
		const interrupts = [{ id: "i1", reason: { type: "approval", level: "R2" } }];
		const block = { id: "c5", tool_name: "create_document", input: { doctype: "ToDo", data: {} }, interrupts };
		const wrapper = mount(ApprovalCard, { props: { block } });
		expect(wrapper.find(".trust-choice").exists()).toBe(true);
	});
});


describe("ApprovalCard Custom Field placement", () => {
	const customField = (data, tool = "create_document", extra = {}) => ({
		id: "p1",
		tool_name: tool,
		input: { doctype: "Custom Field", data, ...extra },
		interrupts,
	});
	const field = { dt: "Customer", insert_after: "email_id", fieldtype: "Data", label: "PO" };

	it("shows where the field will appear, taken from the server's sentence", async () => {
		fieldPlacement.mockResolvedValue({
			sentence: "Will appear on the Details tab, in the Customer section",
			warning: false,
		});
		const wrapper = mount(ApprovalCard, { props: { block: customField(field) } });
		await flushPromises();
		expect(fieldPlacement).toHaveBeenCalledWith("Customer", "email_id", "Data");
		const line = wrapper.find('[data-test="placement"]');
		expect(line.text()).toBe("Will appear on the Details tab, in the Customer section");
		expect(line.classes()).not.toContain("note-warning");
	});

	it("flags a hidden spot with the warning style", async () => {
		fieldPlacement.mockResolvedValue({
			sentence: "Will appear on the More Info tab (collapsed — hidden until someone opens it)",
			warning: true,
		});
		const wrapper = mount(ApprovalCard, { props: { block: customField(field) } });
		await flushPromises();
		expect(wrapper.find('[data-test="placement"]').classes()).toContain("note-warning");
	});

	it("shows nothing and still lets the user approve when the lookup fails", async () => {
		const wrapper = mount(ApprovalCard, { props: { block: customField(field) } });
		await flushPromises();
		expect(wrapper.find('[data-test="placement"]').exists()).toBe(false);
		await wrapper.find(".ql-btn-approve").trigger("click");
		expect(wrapper.emitted("approve")).toHaveLength(1);
	});

	it("skips the lookup for an update that does not name the form, and for other records", async () => {
		mount(ApprovalCard, { props: { block: customField({ label: "PO" }, "update_document", { name: "Customer-po" }) } });
		mount(ApprovalCard, {
			props: { block: { id: "p2", tool_name: "create_document", input: { doctype: "ToDo", data: { dt: "Customer" } }, interrupts } },
		});
		await flushPromises();
		expect(fieldPlacement).not.toHaveBeenCalled();
	});

	it("makes no lookup for an update that names dt but not insert_after", async () => {
		mount(ApprovalCard, { props: { block: customField({ dt: "Customer", depends_on: "eval:doc.qty" }, "update_document", { name: "Customer-po" }) } });
		await flushPromises();
		expect(fieldPlacement).not.toHaveBeenCalled();
	});
});

describe("ApprovalCard field conditions", () => {
	const NOTICE = "Checked in the Desk form only — imports, the API and FACO's own writes are not checked.";
	const card = (input, tool = "create_document") =>
		mount(ApprovalCard, { props: { block: { id: "d1", tool_name: tool, input, interrupts } } });
	const conditionInput = { doctype: "Custom Field", data: { dt: "Sales Order", depends_on: "eval:doc.base_grand_total > 100000" } };

	it("Custom Field create: an eval: condition shows as code under its sentence, with the notice", async () => {
		const wrapper = card(conditionInput);
		await flushPromises();
		const code = wrapper.findComponent(CodePreview);
		expect(code.props("label")).toBe("Depends on: when Base grand total is over 100000");
		expect(code.props("code")).toBe("eval:doc.base_grand_total > 100000");
		expect(code.props("language")).toBe("javascript");
		expect(wrapper.text()).toContain(NOTICE);
		expect(wrapper.find(".condition-toggle").exists()).toBe(false);
	});

	it("shows a bare fieldname condition as a sentence in the normal font", async () => {
		const wrapper = card({ doctype: "Custom Field", data: { dt: "Sales Order", depends_on: "customer" } });
		await flushPromises();
		expect(wrapper.find(".code-preview").exists()).toBe(false);
		const value = wrapper.findAll(".field-value").find((v) => v.find(".condition-value").exists());
		expect(value.classes()).not.toContain("value-mono");
		expect(value.classes()).not.toContain("value-money");
	});

	it("falls back to 'Has a condition' for an expression it cannot read, and still shows the code", async () => {
		const wrapper = card({ doctype: "Custom Field", data: { dt: "Sales Order", depends_on: "eval:doc.a > 1 && doc.b" } });
		await flushPromises();
		const code = wrapper.findComponent(CodePreview);
		expect(code.props("label")).toBe("Depends on: Has a condition");
		expect(code.props("code")).toBe("eval:doc.a > 1 && doc.b");
	});

	it("Custom Field update diffs its eval: condition against the stored one", async () => {
		currentCode.mockReset();
		currentCode.mockResolvedValue({ depends_on: "eval:doc.qty > 1" });
		const wrapper = card({ doctype: "Custom Field", name: "Sales Order-po", data: { depends_on: "eval:doc.qty > 5" } }, "update_document");
		await flushPromises();
		expect(currentCode).toHaveBeenCalledWith("Custom Field", "Sales Order-po", ["depends_on"]);
		expect(wrapper.find(".diff-del").text()).toContain("doc.qty > 1");
		expect(wrapper.find(".diff-add").text()).toContain("doc.qty > 5");
	});

	it("Custom Field update carries the notice", async () => {
		const wrapper = card({ doctype: "Custom Field", name: "Sales Order-po", data: { mandatory_depends_on: "eval:doc.qty" } }, "update_document");
		await flushPromises();
		expect(wrapper.find('[data-test="condition-notice"]').text()).toBe(NOTICE);
		expect(wrapper.text()).toContain("when Qty is set");
	});

	it("Property Setter carries the notice and shows its eval: value as code under its sentence", async () => {
		const wrapper = card({ doctype: "Property Setter", data: { doc_type: "Sales Order", property: "read_only_depends_on", value: "eval:doc.status == 'Closed'" } });
		await flushPromises();
		expect(wrapper.find('[data-test="condition-notice"]').text()).toBe(NOTICE);
		const code = wrapper.findComponent(CodePreview);
		expect(code.props("label")).toBe("Value: when Status is Closed");
		expect(code.props("code")).toBe("eval:doc.status == 'Closed'");
	});

	it("Property Setter value for another property stays a plain field", async () => {
		const wrapper = card({ doctype: "Property Setter", data: { doc_type: "Sales Order", property: "label", value: "eval:x" } });
		await flushPromises();
		expect(wrapper.find(".code-preview").exists()).toBe(false);
	});

	it("a write that sets no condition has no notice", async () => {
		const wrapper = card({ doctype: "Property Setter", data: { property: "hidden", value: "1" } });
		await flushPromises();
		expect(wrapper.find('[data-test="condition-notice"]').exists()).toBe(false);
		expect(wrapper.find(".condition-toggle").exists()).toBe(false);
	});
});

function recordsCard(input, toolName = "create_document", blockInterrupts = []) {
	return mount(ApprovalCard, { props: { block: { id: "b1", tool_name: toolName, input, interrupts: blockInterrupts } } });
}

const masters = (count) =>
	Array.from({ length: count }, (_, i) => ({
		doctype: "Customer Group",
		data: { customer_group_name: `Group ${i + 1}`, parent_customer_group: "All Customer Groups" },
	}));

// 6 Customer Groups, 3 Territories and 12 UOMs, interleaved as a dry run's masters plan can be.
function mixedList() {
	const groups = masters(6);
	const territories = Array.from({ length: 3 }, (_, i) => ({
		doctype: "Territory",
		data: { territory_name: `Zone ${i + 1}`, parent_territory: "All Territories" },
	}));
	const uoms = Array.from({ length: 12 }, (_, i) => ({
		doctype: "UOM",
		data: i % 2 ? { uom_name: `Unit ${i + 1}` } : { uom_name: `Unit ${i + 1}`, must_be_whole_number: 1 },
	}));
	return [groups[0], territories[0], uoms[0], ...groups.slice(1), ...territories.slice(1), ...uoms.slice(1)];
}

const lines = (n) => Array.from({ length: n }, (_, i) => `line_${i} = ${i}`).join("\n");

// One table per doctype: its header keys and its own rows (not the rows of a child table in it).
function recordTables(wrapper) {
	return wrapper.findAll("table.records-table").map((table) => ({
		doctype: table.find("caption").text(),
		columns: table.findAll(":scope > thead > tr > th").map((th) => th.text()),
		rows: table.findAll(":scope > tbody > tr").map((tr) => tr.findAll(":scope > td").map((td) => td.text())),
	}));
}

describe("ApprovalCard with several records", () => {
	it("lists every record being approved in a table, with the subtitle", async () => {
		const wrapper = recordsCard({ documents: masters(3), import_session: "IMP-1" }, "create_document", interrupts);

		expect(recordTables(wrapper)).toEqual([
			{
				doctype: "Customer Group (3)",
				columns: ["Customer group name", "Parent customer group"],
				rows: [
					["Group 1", "All Customer Groups"],
					["Group 2", "All Customer Groups"],
					["Group 3", "All Customer Groups"],
				],
			},
		]);
		expect(wrapper.text()).not.toContain("3 items");
		expect(wrapper.find(".approval-subtitle").text()).toBe(
			"This will write 3 new records to your ERP, all or none",
		);
		await wrapper.find(".ql-btn-approve").trigger("click");
		expect(wrapper.emitted("approve")[0]).toEqual(["b1", [{ interruptId: "i1", response: "approve" }]]);
		await wrapper.find(".ql-btn-reject").trigger("click");
		expect(wrapper.emitted("reject")[0]).toEqual(["b1", [{ interruptId: "i1", response: "rejected" }]]);
	});

	it("shows every key a record writes, _assign and __newname included", () => {
		const wrapper = recordsCard({
			documents: [
				{
					doctype: "Customer Group",
					data: {
						customer_group_name: "Retail",
						parent_customer_group: "All Customer Groups",
						__newname: "Retail-01",
						_assign: '["a@x.com"]',
					},
				},
				masters(1)[0],
			],
		});

		const [table] = recordTables(wrapper);
		expect(table.columns).toEqual(["__newname", "Customer group name", "Parent customer group", "_assign"]);
		expect(table.rows[0]).toEqual(["Retail-01", "Retail", "All Customer Groups", '["a@x.com"]']);
	});

	it("opens a record's child rows instead of saying 3 items", async () => {
		const seenBy = [
			{ name: "r1", user: "a@x.com" },
			{ name: "r2", user: "b@x.com", _delete: true },
			{ user: "c@x.com" },
		];
		const wrapper = recordsCard(
			{
				documents: [
					{ doctype: "Note", name: "N-1", data: { seen_by: seenBy } },
					{ doctype: "Note", name: "N-2", data: { public: 1 } },
				],
			},
			"update_document",
		);

		expect(wrapper.text()).not.toContain("3 items");
		const toggle = wrapper.find("button.rows-toggle");
		expect(toggle.text()).toBe("3 rows");
		expect(wrapper.find("table.rows-table").exists()).toBe(false);
		await toggle.trigger("click");
		const rows = wrapper.find("table.rows-table");
		expect(rows.findAll("th").map((th) => th.text())).toEqual(["Name", "User", "_delete"]);
		expect(rows.findAll(":scope > tbody > tr").map((tr) => tr.findAll("td").map((td) => td.text()))).toEqual([
			["r1", "a@x.com", ""],
			["r2", "b@x.com", "Yes"],
			["", "c@x.com", ""],
		]);
	});

	it("child row control reports aria-expanded", async () => {
		const wrapper = recordsCard(
			{ documents: [{ doctype: "Note", name: "N-1", data: { seen_by: [{ user: "a@x.com" }] } }, { doctype: "Note", name: "N-2", data: { public: 1 } }] },
			"update_document",
		);

		const toggle = wrapper.find("button.rows-toggle");
		expect(toggle.text()).toBe("1 row");
		expect(toggle.attributes("aria-expanded")).toBe("false");
		await toggle.trigger("click");
		expect(toggle.attributes("aria-expanded")).toBe("true");
	});

	it("reveals a 500-character value in full", async () => {
		const description = "d".repeat(499) + "Z";
		const wrapper = recordsCard({
			documents: [
				{ doctype: "ToDo", data: { description } },
				{ doctype: "ToDo", data: { description: "Short" } },
			],
		});

		const cell = () => wrapper.findAll("table.records-table > tbody > tr")[0].find("td");
		expect(cell().text()).not.toContain("Z");
		const toggle = cell().find("button.value-toggle");
		expect(toggle.attributes("aria-expanded")).toBe("false");
		await toggle.trigger("click");
		expect(cell().find(".value-full").text()).toBe(description);
		expect(cell().find("button.value-toggle").attributes("aria-expanded")).toBe("true");
	});

	it("reveals a long script in a record in full", async () => {
		const script = lines(60);
		const wrapper = recordsCard({
			documents: [
				{ doctype: "Web Page", data: { title: "Help", script } },
				{ doctype: "Web Page", data: { title: "About" } },
			],
		});

		const row = () => wrapper.findAll("table.records-table > tbody > tr")[0];
		expect(row().text()).not.toContain("line_59 = 59");
		await row().find("button.value-toggle").trigger("click");
		expect(row().find(".value-full").text()).toBe(script);
	});

	it("renders one table per doctype with one column per field", () => {
		const wrapper = recordsCard({ documents: mixedList() });

		const tables = recordTables(wrapper);
		expect(tables.map((t) => t.doctype)).toEqual(["Customer Group (6)", "Territory (3)", "UOM (12)"]);
		expect(tables.map((t) => t.columns)).toEqual([
			["Customer group name", "Parent customer group"],
			["Territory name", "Parent territory"],
			["UOM name", "Must be whole number"],
		]);
		expect(tables.map((t) => t.rows.length)).toEqual([6, 3, 12]);
		expect(tables[0].rows.map((r) => r[0])).toEqual(["Group 1", "Group 2", "Group 3", "Group 4", "Group 5", "Group 6"]);
	});

	it("leaves a cell empty for a field a record doesn't set", () => {
		const wrapper = recordsCard({ documents: mixedList() });

		const uoms = recordTables(wrapper)[2];
		expect(uoms.rows[0]).toEqual(["Unit 1", "1"]);
		expect(uoms.rows[1]).toEqual(["Unit 2", ""]);
	});

	it("heads a create list with its total and each doctype's count", () => {
		const wrapper = recordsCard({ documents: mixedList() });

		expect(wrapper.find("[data-test='records-heading']").text()).toBe(
			"Create 21: 6 Customer Groups, 3 Territories, 12 UOMs",
		);
	});

	it("heads an update list with Update", () => {
		const wrapper = recordsCard(
			{
				documents: [
					{ doctype: "Customer", name: "C-1", data: { territory: "Karnataka" } },
					{ doctype: "Customer", name: "C-2", data: { territory: "Karnataka" } },
					{ doctype: "Address", name: "A-1", data: { city: "Mysuru" } },
				],
			},
			"update_document",
		);

		expect(wrapper.find("[data-test='records-heading']").text()).toBe("Update 3: 2 Customers, 1 Address");
	});

	it("puts all 100 records in a scroll container", () => {
		const documents = Array.from({ length: 100 }, (_, i) => ({
			doctype: ["Customer Group", "Territory", "UOM"][i % 3],
			data: { [["customer_group_name", "territory_name", "uom_name"][i % 3]]: `Record ${i + 1}` },
		}));
		const wrapper = recordsCard({ documents });

		const scroll = wrapper.find("[data-test='records-scroll']");
		expect(scroll.findAll("table.records-table > tbody > tr")).toHaveLength(100);
		expect(scroll.text()).toContain("Record 100");
		expect(scroll.element.style.maxHeight).toBe("320px");
		expect(wrapper.text()).not.toMatch(/Show all \d+/);
	});

	it("starts an update row with the record's name", () => {
		const wrapper = recordsCard(
			{
				documents: [
					{ doctype: "Customer", name: "C-1", data: { territory: "Karnataka", credit_limit: 0 } },
					{ doctype: "Customer", name: "C-2", data: { territory: "Kerala" } },
				],
			},
			"update_document",
		);

		const [table] = recordTables(wrapper);
		expect(table.columns).toEqual(["Name", "Territory", "Credit limit"]);
		expect(table.rows).toEqual([
			["C-1", "Karnataka", "0"],
			["C-2", "Kerala", ""],
		]);
	});

	it("starts a create row with its name field", () => {
		const wrapper = recordsCard({
			documents: [
				{ doctype: "Customer Group", data: { parent_customer_group: "All Customer Groups", customer_group_name: "Hospitals" } },
				{ doctype: "Market Segment", data: { description: "Care", market_segment: "Healthcare" } },
			],
		});

		const [groups, segments] = recordTables(wrapper);
		expect(groups.columns[0]).toBe("Customer group name");
		expect(groups.rows[0][0]).toBe("Hospitals");
		expect(segments.columns[0]).toBe("Market segment");
		expect(segments.rows[0][0]).toBe("Healthcare");
	});

	it("every toggle is a button with aria-expanded that follows its state", async () => {
		const list = recordsCard(
			{
				documents: [
					{ doctype: "Note", name: "N-1", data: { content: "c".repeat(300), seen_by: [{ user: "a@x.com" }] } },
					{ doctype: "Note", name: "N-2", data: { public: 1 } },
				],
			},
			"update_document",
		);
		const single = mount(ApprovalCard, {
			props: {
				block: {
					id: "s1",
					tool_name: "create_document",
					input: {
						doctype: "Workflow",
						data: {
							a: "1",
							b: "2",
							c: "3",
							d: "4",
							e: "5",
							note: "n".repeat(300),
							// long enough to fold: a short script is shown whole, with no toggle
							script: lines(20),
							states: Array.from({ length: 12 }, (_, i) => ({ state: `S${i}` })),
						},
					},
					interrupts,
				},
			},
		});

		const toggles = [
			[list, "button.records-toggle"],
			[list, "button.rows-toggle"],
			[list, "button.value-toggle"],
			[single, "button.field-toggle"],
			[single, "button.child-rows-toggle"],
			[single, "button.code-toggle"],
		];
		for (const [wrapper, selector] of toggles) {
			const toggle = wrapper.find(selector);
			expect(toggle.exists(), selector).toBe(true);
			expect(toggle.element.tagName, selector).toBe("BUTTON");
			expect(toggle.attributes("aria-expanded"), selector).toBe("false");
			await toggle.trigger("click");
			expect(wrapper.find(selector).attributes("aria-expanded"), selector).toBe("true");
			await wrapper.find(selector).trigger("click");
			expect(wrapper.find(selector).attributes("aria-expanded"), selector).toBe("false");
		}
		// The long note is folded behind Show all fields; open it, then its own toggle.
		await single.find("button.field-toggle").trigger("click");
		const valueToggle = single.find("button.value-toggle");
		expect(valueToggle.attributes("aria-expanded")).toBe("false");
		await valueToggle.trigger("click");
		expect(single.find("button.value-toggle").attributes("aria-expanded")).toBe("true");
	});

	it("says how many records an update list changes", () => {
		const wrapper = recordsCard(
			{
				documents: [
					{ doctype: "Customer", name: "C-1", data: { territory: "Karnataka" } },
					{ doctype: "Customer", name: "C-2", data: { territory: "Karnataka" } },
				],
			},
			"update_document",
		);

		expect(wrapper.find(".approval-subtitle").text()).toBe(
			"This will modify 2 existing records in your ERP, all or none",
		);
	});

	it("leaves a single-record card as it was", () => {
		const wrapper = recordsCard({ doctype: "ToDo", data: { description: "Call the bank" } });

		expect(wrapper.find(".approval-records").exists()).toBe(false);
		expect(wrapper.find(".approval-subtitle").text()).toBe("This will write a new record to your ERP");
		// The title names the record now, so its description isn't repeated as a field
		expect(wrapper.find(".approval-title").text()).toContain("Call the bank");
	});
});

describe("ApprovalCard heading and progress", () => {
	const todo = { id: "h1", tool_name: "create_document", input: { doctype: "ToDo", data: { description: "Call Blue Harbor", priority: "High" } }, interrupts };

	it("leads with what FACO wants to do, from the arguments", () => {
		const wrapper = mount(ApprovalCard, { props: { block: todo } });
		expect(wrapper.find(".approval-title").text()).toBe("Create ToDo “Call Blue Harbor”");
		expect(wrapper.find('[data-test="ix-waiting"]').exists()).toBe(true);
	});

	it("shows Approving… on the button that was clicked while the decision is sent", async () => {
		const wrapper = mount(ApprovalCard, { props: { block: todo } });
		await wrapper.find(".ql-btn-approve").trigger("click");
		// The parent sets submitting once it starts sending the decision.
		await wrapper.setProps({ submitting: true });
		const approve = wrapper.find(".ql-btn-approve");
		expect(approve.text()).toBe("Approving…");
		expect(approve.attributes("aria-busy")).toBe("true");
		expect(wrapper.find(".ql-btn-reject").attributes("aria-busy")).toBeUndefined();
	});

	it("drops the waiting signal once decided", () => {
		const wrapper = mount(ApprovalCard, { props: { block: { ...todo, decision: { resolution: "approved" } } } });
		expect(wrapper.find('[data-test="ix-waiting"]').exists()).toBe(false);
		expect(wrapper.find(".decided-label").text()).toBe("Approved");
	});
});

describe("ApprovalCard on an update that empties or replaces a child table", () => {
	// #34540: update_document given items [] deletes every row, and rows without a name replace
	// them all, while the card showed "—" or a plain table, like a field not sent or rows added
	const update = (items) =>
		mount(ApprovalCard, {
			props: {
				block: { id: "c1", tool_name: "update_document", input: { doctype: "Sales Order", name: "SO-1", data: { items } }, interrupts },
			},
		});

	it("says an empty list removes all its rows, in sight", () => {
		const wrapper = update([]);
		expect(wrapper.find(".table-replaced").text()).toBe("Items: Removes all its rows");
		expect(wrapper.find(".approval-table").exists()).toBe(false);
	});

	it("says rows without a name replace all its rows, above the rows", () => {
		const wrapper = update([{ item_code: "SRV-001", qty: 1 }]);
		expect(wrapper.find(".table-replaced").text()).toBe("Items: Replaces all its rows with 1");
		expect(wrapper.text()).toContain("SRV-001");
	});

	it("says bare values replace all its rows, above the values", () => {
		const wrapper = mount(ApprovalCard, {
			props: {
				block: {
					id: "c2",
					tool_name: "update_document",
					input: { doctype: "Pricing Rule", name: "PR-1", data: { customer_groups: ["Retail", "Export"] } },
					interrupts,
				},
			},
		});
		expect(wrapper.find(".table-replaced").text()).toBe("Customer groups: Replaces all its rows with 2");
		expect(wrapper.findAll(".value-lines li").map((li) => li.text())).toEqual(["Retail", "Export"]);
	});

	it("says nothing when the rows are named, as the update patches them", () => {
		expect(update([{ name: "row-1", qty: 2 }]).find(".table-replaced").exists()).toBe(false);
	});

	it("says so for each record of a batch update", () => {
		const documents = [
			{ doctype: "Sales Order", name: "SO-1", data: { items: [] } },
			{ doctype: "Sales Order", name: "SO-2", data: { items: [{ item_code: "SRV-001", qty: 1 }] } },
		];
		const wrapper = recordsCard({ documents }, "update_document", interrupts);
		expect(wrapper.findAll(".table-replaced").map((p) => p.text())).toEqual([
			"Removes all its rows",
			"Replaces all its rows with 1",
		]);
	});

	it("shows a batch record's bare values beside the warning", () => {
		const documents = [{ doctype: "Pricing Rule", name: "PR-1", data: { customer_groups: ["Retail", "Export"] } }];
		const [table] = recordTables(recordsCard({ documents }, "update_document", interrupts));
		const cell = table.rows[0][table.columns.indexOf("Customer groups")];
		expect(cell).toContain("Replaces all its rows with 2");
		expect(cell).toContain("Retail");
	});
});

describe("ApprovalCard blank values", () => {
	it("leaves out a blank field on an action, but keeps one an update clears", async () => {
		const action = mount(ApprovalCard, {
			props: { block: { id: "b1", tool_name: "document_action", input: { doctype: "Sales Order", name: "SO-1", action: "submit", reason: "" }, interrupts } },
		});
		expect(action.findAll(".field-key").map((k) => k.text())).toEqual([]);
		const update = mount(ApprovalCard, {
			props: { block: { id: "b2", tool_name: "update_document", input: { doctype: "ToDo", name: "TD-1", data: { description: "" } }, interrupts } },
		});
		await flushPromises();
		expect(rowText(update.find('[data-test="change-row"]'))).toBe("Description → —");
	});
});

describe("ApprovalCard for run_python_code", () => {
	// The user approves server code here: it reads line by line, not folded into one paragraph
	const script = [
		"# Count the customers in each group",
		'groups = frappe.get_all("Customer Group", pluck="name")',
		'counts = {g: frappe.db.count("Customer", {"customer_group": g}) for g in groups}',
		"print(sorted(counts.items(), key=lambda kv: -kv[1])[:5])",
	].join("\n");
	const pythonBlock = (input) => ({ id: "py1", tool_name: "run_python_code", input, interrupts });

	it("shows the code in the code box, every line, as Python", () => {
		const wrapper = mount(ApprovalCard, { props: { block: pythonBlock({ code: script }) } });
		const box = wrapper.findAllComponents(CodePreview).find((c) => c.props("label") === "Code");
		expect(box).toBeTruthy();
		expect(box.props("language")).toBe("python");
		expect(box.find("pre").text()).toContain('groups = frappe.get_all("Customer Group", pluck="name")');
		expect(box.find("pre").text().split("\n").length).toBeGreaterThanOrEqual(4);
		expect(wrapper.findAll(".field-key").map((k) => k.text())).not.toContain("Code");
	});

	it("keeps its other inputs as plain fields", () => {
		const wrapper = mount(ApprovalCard, {
			props: { block: pythonBlock({ code: script, return_variables: ["counts"] }) },
		});
		expect(wrapper.text()).toContain("Return variables");
		expect(wrapper.text()).toContain("counts");
	});

	it("leaves a field named code plain on a record", () => {
		const wrapper = mount(ApprovalCard, {
			props: {
				block: { id: "c1", tool_name: "create_document", input: { doctype: "Item Barcode", data: { code: "8901234" } }, interrupts },
			},
		});
		expect(wrapper.findAllComponents(CodePreview).length).toBe(0);
		expect(wrapper.findAll(".field-key").map((k) => k.text())).toContain("Code");
	});
});

describe("ApprovalCard for an opening entry (#34433)", () => {
	it("shows its totals and the line to Temporary Opening that balances it", () => {
		const input = {
			session: "IMP-1",
			company: "Acme",
			cut_off: "2026-03-31",
			rows: 12,
			total_debit: 1500,
			total_credit: 1200,
			balancing_amount: -300,
			covered_debit: 0,
			covered_credit: 0,
			excluded_debit: 50,
			excluded_credit: 0,
		};
		const wrapper = mount(ApprovalCard, {
			props: { block: { id: "o1", tool_name: "import_opening_balances", input, interrupts } },
		});
		const summary = wrapper.find(".opening-approval");
		expect(summary.exists()).toBe(true);
		expect(summary.text()).toContain("1,500.00");
		expect(summary.text()).toContain("1,200.00");
		expect(summary.text()).toContain("Credit 300.00 to Temporary Opening");
		expect(summary.text()).toContain("Left out");
		expect(summary.text()).not.toContain("Covered by other imports");
	});
});

describe("ApprovalCard code in child rows and HTML fields", () => {
	const OPEN = "eval:doc.status == 'Open'";
	const update = (doctype, name, data) =>
		mount(ApprovalCard, { props: { block: { id: "r1", tool_name: "update_document", input: { doctype, name, data }, interrupts } } });

	it("diffs a transition's condition against the stored row", async () => {
		currentCode.mockReset();
		currentCode.mockResolvedValue({
			transitions: [{ name: "t1", state: "Pending", action: "Approve", next_state: "Approved", condition: "doc.total < 1000" }],
		});
		const wrapper = update("Workflow", "PO", { transitions: [{ name: "t1", condition: "doc.total < 5000" }] });
		await flushPromises();
		expect(currentCode).toHaveBeenCalledWith("Workflow", "PO", ["transitions"]);
		const code = wrapper.findComponent(CodePreview);
		expect(code.props("previous")).toBe("doc.total < 1000");
		expect(wrapper.find(".diff-del").text()).toContain("doc.total < 1000");
		expect(wrapper.find(".diff-add").text()).toContain("doc.total < 5000");
	});

	it("diffs a DocType field's eval: condition by fieldname, and keeps a bare one in the table", async () => {
		currentCode.mockReset();
		currentCode.mockResolvedValue({
			fields: [{ name: "f1", fieldname: "notes", fieldtype: "Data", depends_on: OPEN, mandatory_depends_on: "", read_only_depends_on: "", options: "" }],
		});
		const fields = [
			{ fieldname: "notes", fieldtype: "Data", depends_on: "eval:doc.status == 'Closed'" },
			{ fieldname: "summary", fieldtype: "Data", depends_on: "status" },
		];
		const wrapper = update("DocType", "Visit", { fields });
		await flushPromises();
		expect(currentCode).toHaveBeenCalledWith("DocType", "Visit", ["fields"]);
		const code = wrapper.findAllComponents(CodePreview);
		expect(code.map((c) => c.props("label"))).toEqual(["Fields, row 1: Depends on"]);
		expect(wrapper.find(".diff-del").text()).toContain("'Open'");
		expect(wrapper.find(".diff-add").text()).toContain("'Closed'");
		const table = wrapper.find("table.child-table").text();
		expect(table).toContain("status");
		expect(table).not.toContain("eval:");
	});

	it("diffs a Custom Field's HTML markup against the stored one", async () => {
		currentCode.mockReset();
		currentCode.mockResolvedValue({ options: "<b>old</b>" });
		const wrapper = update("Custom Field", "ToDo-banner", { options: "<b>new</b>" });
		await flushPromises();
		expect(currentCode).toHaveBeenCalledWith("Custom Field", "ToDo-banner", ["options"]);
		expect(wrapper.find(".diff-del").text()).toContain("old");
		expect(wrapper.find(".diff-add").text()).toContain("new");
	});

	it("keeps a Custom Field's or Property Setter's plain options out of the code", async () => {
		const select = update("Custom Field", "ToDo-kind", { options: "Open\nClosed" });
		const link = update("Property Setter", "ToDo-ref-options", { property: "options", value: "Customer" });
		const markup = update("Property Setter", "File-preview_html-options", { property: "options", value: "<i>{{ doc.name }}</i>" });
		await flushPromises();
		expect(select.find(".code-preview").exists()).toBe(false);
		expect(link.find(".code-preview").exists()).toBe(false);
		expect(markup.findComponent(CodePreview).props("language")).toBe("xml");
	});
});

describe("ApprovalCard opening a dormant DocType", () => {
	const card = (tool, input) =>
		mount(ApprovalCard, { props: { block: { id: "o1", tool_name: tool, input, interrupts } } });
	const entries = [
		{ source: "Custom Field", name: "Site Visit-region", field: "region", key: "depends_on", code: "eval:doc.status == 'Open'" },
		{ source: "Custom Field", name: "Site Visit-banner", field: "banner", key: "options", code: "<div>{{ doc.status }}</div>" },
	];

	it("lists each Custom Field's code when a permission opens the DocType", async () => {
		codeGoingLive.mockResolvedValue(entries);
		const wrapper = card("create_document", { doctype: "Custom DocPerm", data: { parent: "Site Visit", role: "Employee" } });
		await flushPromises();
		expect(codeGoingLive).toHaveBeenCalledWith({ target: "Site Visit" });
		const section = wrapper.find('[data-test="opening-code"]');
		expect(section.exists()).toBe(true);
		const code = section.findAllComponents(CodePreview).map((c) => [c.props("label"), c.props("code")]);
		expect(code).toEqual([
			["Custom Field region: Depends on", "eval:doc.status == 'Open'"],
			["Custom Field banner: Options", "<div>{{ doc.status }}</div>"],
		]);
	});

	it("asks about a DocType role change, and blocks approval until the code loads", async () => {
		let resolve;
		codeGoingLive.mockReturnValue(new Promise((r) => (resolve = r)));
		const wrapper = card("update_document", { doctype: "DocType", name: "Site Visit", data: { permissions: [{ role: "Employee" }] } });
		await flushPromises();
		expect(codeGoingLive).toHaveBeenCalledWith({ target: "Site Visit" });
		expect(wrapper.find('[data-test="opening-code-loading"]').exists()).toBe(true);
		const approve = wrapper.find(".ql-btn-approve");
		expect(approve.attributes("disabled")).toBeDefined();
		resolve(entries);
		await flushPromises();
		expect(wrapper.find('[data-test="opening-code-loading"]').exists()).toBe(false);
		expect(wrapper.find('[data-test="opening-code"]').findAllComponents(CodePreview)).toHaveLength(2);
	});

	it("warns when the code cannot be loaded, and shows nothing for a DocType with no code going live", async () => {
		codeGoingLive.mockRejectedValue(new Error("denied"));
		const failed = card("update_document", { doctype: "Custom DocPerm", name: "p1", data: { role: "Employee" } });
		await flushPromises();
		expect(codeGoingLive).toHaveBeenCalledWith({ customDocperm: "p1" });
		expect(failed.find('[data-test="opening-code-missing"]').exists()).toBe(true);
		codeGoingLive.mockReset();
		codeGoingLive.mockResolvedValue([]);
		const empty = card("create_document", { doctype: "Custom DocPerm", data: { parent: "Plain", role: "Employee" } });
		await flushPromises();
		expect(empty.find('[data-test="opening-code"]').exists()).toBe(false);
	});
});

// The decision controls are frappe-ui components. The mount has no router plugin, as in the Desk widget.
describe("ApprovalCard on frappe-ui controls", () => {
	const deleteBlock = { id: "d1", tool_name: "delete_document", input: { doctype: "ToDo", name: "TD-1" }, interrupts };
	const gmailFull = {
		id: "g3",
		tool_name: "gmail_send_message",
		app: "Gmail",
		app_tool: "send_message",
		required: ["to"],
		input: GMAIL_SEND_FULL,
		interrupts: [{ id: "i1", reason: { type: "approval", app: "Gmail", app_tool: "send_message", required: ["to"] } }],
	};
	const plainBlock = { id: "u1", tool_name: "update_document", input: { doctype: "ToDo", name: "TD-1", data: { status: "Closed" } }, interrupts };
	// A create shows the ledger (A) card; plainBlock, an update, shows a preview (B) card.
	const ledgerBlock = { id: "c1", tool_name: "create_document", input: { doctype: "ToDo", data: { description: "x" } }, interrupts };

	it("approve is a solid Button and reject a subtle one, each hook on the <button> itself", () => {
		const wrapper = mount(ApprovalCard, { props: { block: ledgerBlock } });
		expect(wrapper.find("button.ql-btn-approve").exists()).toBe(true);
		expect(wrapper.find("button.ql-btn-reject").exists()).toBe(true);
		const approve = fuiButton(wrapper, (b) => b.classes().includes("ql-btn-approve"));
		const reject = fuiButton(wrapper, (b) => b.classes().includes("ql-btn-reject"));
		expect(approve.props("variant")).toBe("solid");
		expect(approve.props("theme")).toBe("gray");
		expect(reject.props("variant")).toBe("subtle");
	});

	it("a delete's primary has the red theme", () => {
		const wrapper = mount(ApprovalCard, { props: { block: deleteBlock } });
		expect(fuiButton(wrapper, (b) => b.classes().includes("ql-btn-approve")).props("theme")).toBe("red");
	});

	it("the trust toggle is a frappe-ui Checkbox", () => {
		const wrapper = mount(ApprovalCard, { props: { block: plainBlock } });
		expect(wrapper.findComponent(Checkbox).exists()).toBe(true);
		expect(wrapper.find(".trust-choice input[type=checkbox]").exists()).toBe(true);
	});

	it("Change it in chat is a ghost Button that keeps its data-test", () => {
		const wrapper = mount(ApprovalCard, { props: { block: gmailFull } });
		const change = fuiButton(wrapper, (b) => b.attributes("data-test") === "change-in-chat");
		expect(change.element.tagName).toBe("BUTTON");
		expect(change.props("variant")).toBe("ghost");
	});

	it("while submitting both buttons are disabled and a second click emits nothing", async () => {
		const wrapper = mount(ApprovalCard, { props: { block: plainBlock } });
		await flushPromises();
		await wrapper.find(".ql-btn-approve").trigger("click");
		await wrapper.setProps({ submitting: true });
		expect(wrapper.find(".ql-btn-approve").attributes("disabled")).toBeDefined();
		expect(wrapper.find(".ql-btn-reject").attributes("disabled")).toBeDefined();
		await wrapper.find(".ql-btn-approve").trigger("click");
		await wrapper.find(".ql-btn-reject").trigger("click");
		expect(wrapper.emitted("approve")).toHaveLength(1);
		expect(wrapper.emitted("reject")).toBeUndefined();
	});

	it("two synchronous clicks, before submitting re-renders, emit one decision", async () => {
		const wrapper = mount(ApprovalCard, { props: { block: plainBlock } });
		await flushPromises();
		const approve = wrapper.find(".ql-btn-approve");
		const reject = wrapper.find(".ql-btn-reject");
		approve.element.click();
		approve.element.click();
		reject.element.click();
		await flushPromises();
		expect(wrapper.emitted("approve")).toHaveLength(1);
		expect(wrapper.emitted("reject")).toBeUndefined();
	});

	it("marks a destructive primary with its own hook class", () => {
		const destructive = mount(ApprovalCard, { props: { block: deleteBlock } });
		expect(destructive.find(".ql-btn-approve").classes()).toContain("is-destructive");
		const plain = mount(ApprovalCard, { props: { block: plainBlock } });
		expect(plain.find(".ql-btn-approve").classes()).not.toContain("is-destructive");
	});

	it("a detail toggle is a ghost Button keeping its class, data-test and aria-expanded", () => {
		const wrapper = mount(ApprovalCard, { props: { block: { id: "m1", tool_name: "create_document", input: { doctype: "ToDo", data: Object.fromEntries("abcdefghij".split("").map((k) => [`field_${k}`, k])) }, interrupts } } });
		const toggle = fuiButton(wrapper, (b) => b.attributes("data-test") === "field-toggle");
		expect(toggle.props("variant")).toBe("ghost");
		expect(toggle.classes()).toContain("field-toggle");
		expect(toggle.attributes("aria-expanded")).toBe("false");
	});

	it("a decision whose send failed can be made again", async () => {
		const wrapper = mount(ApprovalCard, { props: { block: plainBlock } });
		await flushPromises();
		await wrapper.find(".ql-btn-approve").trigger("click");
		// The parent sets submitting while it sends, and clears it when the send fails.
		await wrapper.setProps({ submitting: true });
		await wrapper.setProps({ submitting: false });
		await wrapper.find(".ql-btn-approve").trigger("click");
		expect(wrapper.emitted("approve")).toHaveLength(2);
	});

	// A preview (B) card's action bar is --ql-subtle, a subtle Button's own fill: its secondary would
	// read as plain text there, so it takes an outline. Ledger cards keep the subtle secondary.
	it("outlines the secondary button on a preview card and keeps it subtle on a ledger card", () => {
		const isReject = (b) => b.classes().includes("ql-btn-reject");
		const preview = mount(ApprovalCard, { props: { block: gmailFull } });
		expect(preview.find("section.ix-preview").exists()).toBe(true);
		expect(fuiButton(preview, isReject).props("variant")).toBe("outline");
		const ledger = mount(ApprovalCard, { props: { block: ledgerBlock } });
		expect(ledger.find("section.ix-preview").exists()).toBe(false);
		expect(fuiButton(ledger, isReject).props("variant")).toBe("subtle");
	});
});
