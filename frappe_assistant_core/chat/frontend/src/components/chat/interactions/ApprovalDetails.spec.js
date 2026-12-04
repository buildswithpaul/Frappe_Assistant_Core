import { mount, flushPromises } from "@vue/test-utils";
import { describe, it, expect, vi } from "vitest";

vi.mock("@/api/client", () => ({
	api: {
		tools: {
			currentCode: vi.fn().mockResolvedValue({}),
			fieldPlacement: vi.fn().mockResolvedValue(null),
			codeGoingLive: vi.fn().mockResolvedValue([]),
		},
	},
}));

import ApprovalDetails from "@/components/chat/interactions/ApprovalDetails.vue";
import { fieldLabel } from "@/components/chat/toolblock/toolView";
import { appBlock, CALENDAR_CREATE_EVENT, managedBlock } from "@/components/chat/interactions/preview/previews.testdata";

// Appendix A's padded create_event as an update with no start, so no preview kind applies and the
// card is the plain field list. Required is what Google's update_event asks for.
const { startTime, endTime, ...CALENDAR_NO_START } = CALENDAR_CREATE_EVENT;
const calendarBlock = () => ({
	...appBlock("Google Calendar", "update_event", { ...CALENDAR_NO_START, eventId: "evt_9f2" }),
	required: ["calendarId", "eventId"],
});

const keys = (wrapper) => wrapper.findAll(".field-key").map((k) => k.text());
const mountDetails = (block, props = {}) => mount(ApprovalDetails, { props: { block, ...props } });

describe("ApprovalDetails field list", () => {
	it("test_labels_are_readable", () => {
		expect(fieldLabel("attendeeEmails")).toBe("Attendee emails");
		expect(fieldLabel("use_default_reminders")).toBe("Use default reminders");
		const wrapper = mountDetails(calendarBlock());
		expect(keys(wrapper)[0]).toBe("Calendar ID");
		expect(keys(wrapper)).not.toContain("calendarId");
	});

	it("test_required_first_then_values_then_hidden_empties", async () => {
		const wrapper = mountDetails(calendarBlock());
		// required first (input order is calendarId ... eventId last), then what is set, in input order
		// AVAILABILITY_UNSPECIFIED is the enum's unset value: it waits with the empties.
		expect(keys(wrapper)).toEqual(["Calendar ID", "Event ID", "Event type", "Notification level"]);
		for (const empty of ["Add google meet URL", "All day", "Attachments", "Availability", "Color ID", "Description", "Location"]) {
			expect(keys(wrapper)).not.toContain(empty);
		}
		await wrapper.find('[data-test="field-toggle"]').trigger("click");
		const all = keys(wrapper);
		expect(all.slice(0, 2)).toEqual(["Calendar ID", "Event ID"]);
		// every set value precedes every empty one
		expect(all.indexOf("Visibility")).toBeLessThan(all.indexOf("Add google meet URL"));
		expect(all.indexOf("Visibility")).toBeLessThan(all.indexOf("Availability"));
		for (const empty of ["Add google meet URL", "All day", "Attachments", "Availability", "Color ID", "Description", "Location", "Recurrence data"]) {
			expect(all).toContain(empty);
		}
	});

	it("falls back to input order when AR sends no required list", () => {
		const block = appBlock("Gmail", "send_message", { subject: "Hi", to: ["a@x.com"] });
		delete block.required;
		expect(keys(mountDetails(block))).toEqual(["Subject", "To"]);
	});

	it("reads a list inline, comma-joined", () => {
		const block = appBlock("Gmail", "send_message", { to: ["a@x.com", "b@x.com"], subject: "Hi" });
		const wrapper = mountDetails(block);
		expect(wrapper.find(".value-list").exists()).toBe(false);
		expect(wrapper.find(".field-value").text()).toBe("a@x.com, b@x.com");
	});

	it("test_more_count_hidden_when_expanded", async () => {
		const wrapper = mountDetails(calendarBlock());
		expect(wrapper.find('[data-test="field-more"]').text()).toMatch(/^\+ \d+ more$/);
		expect(wrapper.find('[data-test="field-toggle"]').text()).toBe("Show all fields");
		await wrapper.find('[data-test="field-toggle"]').trigger("click");
		expect(wrapper.find('[data-test="field-more"]').exists()).toBe(false);
		expect(wrapper.find('[data-test="field-toggle"]').text()).toBe("Hide fields");
	});

	it("opened from a preview it has no toggle and no count", () => {
		const wrapper = mountDetails(calendarBlock(), { expanded: true });
		expect(wrapper.find('[data-test="field-more"]').exists()).toBe(false);
		expect(wrapper.find('[data-test="field-toggle"]').exists()).toBe(false);
		expect(keys(wrapper)).toContain("Color ID");
	});

	it("shows markup inert, in a bounded box", () => {
		const html = '<p>Hello <b>Priya</b></p><style>body{display:none}</style><img src=x onerror="window.__pwned=1">';
		const block = appBlock("Gmail", "create_draft", { subject: "Hi", body: html });
		const box = mountDetails(block).find('[data-test="field-html"]');
		expect(box.html()).toContain("<b>Priya</b>");
		expect(box.find("style").exists()).toBe(false);
		expect(box.find("img").exists()).toBe(false);
		expect(box.html()).not.toContain("onerror");
		expect(window.__pwned).toBeUndefined();
	});

	// An older AR sends no app, app_tool or required: the card falls back to the plain field list.
	it("renders an HTML body safely on a card from an older AR, with no literal tags", () => {
		const block = {
			type: "interaction",
			id: "old-1",
			tool_name: "gmail_create_draft",
			input: { to: ["priya@example.com"], body: '<p>Hi Priya,</p><img src=x onerror="window.__pwned=1">' },
			interrupts: [{ id: "i1", reason: { type: "approval" } }],
		};
		const wrapper = mountDetails(block);
		const box = wrapper.find('[data-test="field-html"]');
		expect(box.exists()).toBe(true);
		expect(box.text()).toContain("Hi Priya,");
		expect(wrapper.text()).not.toContain("<p>");
		expect(box.find("img").exists()).toBe(false);
	});

	it("shows a link's real address beside its text", () => {
		const body = '<p><a href="https://evil.test/x">Open invoice</a></p>';
		const box = mountDetails(appBlock("Gmail", "create_draft", { subject: "Hi", body })).find('[data-test="field-html"]');
		expect(box.text()).toContain("Open invoice");
		expect(box.text()).toContain("https://evil.test/x");
	});

	it("says when part of the value is not shown", () => {
		const body = "<p>Hi</p><style>p{display:none}</style>";
		const wrapper = mountDetails(appBlock("Gmail", "create_draft", { subject: "Hi", body }));
		expect(wrapper.find('[data-test="field-hidden"]').text()).toMatch(/not shown here but will be sent/);
		const plain = mountDetails(appBlock("Gmail", "create_draft", { subject: "Hi", body: "<p>Hi</p>" }));
		expect(plain.find('[data-test="field-hidden"]').exists()).toBe(false);
	});

	it("test_managed_card_unchanged_order", () => {
		const block = managedBlock("create_document", {
			doctype: "Customer",
			data: { territory: "India", customer_name: "Acme", status: "Open", customer_group: "", disabled: 0 },
		});
		// today's logic: the title names the doctype and customer, blanks are dropped, labels are sentence case
		const wrapper = mountDetails(block);
		expect(keys(wrapper)).toEqual(["Status", "Territory", "Disabled"]);
		expect(wrapper.find('[data-test="field-more"]').exists()).toBe(false);
	});

	it("renders nothing for a card whose every field is in the title", () => {
		const block = managedBlock("document_action", { doctype: "Sales Invoice", name: "ACC-SINV-1", action: "submit" });
		const wrapper = mountDetails(block);
		expect(wrapper.find(".approval-table").exists()).toBe(false);
		expect(wrapper.element.children?.length ?? 0).toBe(0);
	});

	it("emits blocking false when it goes away", async () => {
		const wrapper = mountDetails(calendarBlock());
		await flushPromises();
		wrapper.unmount();
		expect(wrapper.emitted("blocking").at(-1)).toEqual([false]);
	});
});
