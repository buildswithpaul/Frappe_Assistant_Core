// A Calendar delete_event sends only ids, so the card names the event from what AR read of it
// (`reason.target`). Each case builds its block the way the socket event does, then mounts the card.
import { flushPromises, mount } from "@vue/test-utils";
import { ref } from "vue";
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

import { createBlockHandlers } from "@/stores/chat/blockHandlers";
import ApprovalCard from "../../ApprovalCard.vue";
// ApprovalCard loads its preview body lazily; loaded here once, a card's body shows after one flush.
import "../ApprovalPreview.vue";
import { DELETE_EVENT_TARGET, LIVE, appBlock } from "../previews.testdata";

const INPUT = { eventId: LIVE.deleteEvent.eventId, calendarId: "primary" };

// The card's block as FAC builds it from AR's approval_required event.
function socketBlock(input, target) {
	const messages = ref([{ role: "assistant", isStreaming: true, blocks: [], _requestId: "req-1" }]);
	const handlers = createBlockHandlers({
		messages,
		isStreaming: ref(true),
		hasPendingInteraction: ref(false),
		activeThinkingBlockId: ref(null),
		activeToolCallId: ref(null),
		streamRequestId: ref("req-1"),
	});
	const reason = { type: "approval", app: "Calendar", app_tool: "delete_event", required: ["eventId"], target };
	handlers.handleApprovalRequired({
		tool_id: "tu-1",
		tool_name: "calendar_delete_event",
		input,
		interrupts: [{ id: "i-1", reason }],
	});
	return messages.value[0].blocks[0];
}

async function card(block) {
	const wrapper = mount(ApprovalCard, { props: { block } });
	await flushPromises();
	return wrapper;
}
const deleteCard = (target, input = INPUT) => card(socketBlock(input, target));
// Intl spaces a range and its AM/PM with thin and narrow no-break spaces.
const plain = (text) => text.replace(/\s+/g, " ");
const named = (wrapper) => wrapper.find('[data-test="delete-identifier"]').text();
const details = (wrapper) => plain(wrapper.find(".record-details").text());

const WHEN = /^Wed, Dec 30, 2026 · 3:00 – 3:30 PM (GMT\+5:30|IST) · Your main calendar$/;

describe("Calendar delete_event: the event AR read", () => {
	it("is named by its title, with its date and time, and no guests when it has none", async () => {
		const wrapper = await deleteCard(DELETE_EVENT_TARGET);

		expect(named(wrapper)).toBe("Dentist");
		expect(details(wrapper)).toMatch(WHEN);
		expect(wrapper.text()).not.toMatch(/guest/i);
		expect(wrapper.text()).not.toContain(INPUT.eventId);
	});

	it("keeps the event id in the field list", async () => {
		const wrapper = await deleteCard(DELETE_EVENT_TARGET);

		await wrapper.find('[data-test="preview-show-fields"]').trigger("click");

		expect(wrapper.text()).toContain(INPUT.eventId);
	});

	it("is read from a stored block, which has the reason only under its interrupt", async () => {
		const block = appBlock("Calendar", "delete_event", INPUT);
		block.interrupts[0].reason.target = DELETE_EVENT_TARGET;

		expect(named(await card(block))).toBe("Dentist");
	});

	it("says what guests hear only when the event has guests", async () => {
		const guests = { ...DELETE_EVENT_TARGET, guests: true };
		const said = [
			[undefined, "Guests will be notified"],
			["ALL", "Guests will be notified"],
			["NONE", "Guests won't be notified"],
			["EXTERNAL_ONLY", "Only guests outside your organisation are notified"],
		];
		for (const [notificationLevel, line] of said) {
			const input = { ...INPUT, notificationLevel };
			expect(details(await deleteCard(guests, input))).toContain(line);
			expect((await deleteCard(DELETE_EVENT_TARGET, input)).text()).not.toMatch(/guest/i);
		}
	});

	it("says a series goes whole, from its first date", async () => {
		const wrapper = await deleteCard({ ...DELETE_EVENT_TARGET, recurring: true });

		expect(details(wrapper)).toContain("Every event in this repeating series, from Wed, Dec 30, 2026");
	});

	it("names an all-day event's days with the year", async () => {
		const days = (start, end) => ({ ...DELETE_EVENT_TARGET, start: { date: start }, end: { date: end } });

		expect(details(await deleteCard(days("2026-12-30", "2026-12-31")))).toContain("Wed, Dec 30, 2026 · All day");
		expect(details(await deleteCard(days("2026-12-30", "2027-01-02")))).toMatch(
			/Dec 30, 2026 – Jan 1, 2027 · All day/,
		);
	});

	it("says an event with no title has none", async () => {
		const wrapper = await deleteCard({ ...DELETE_EVENT_TARGET, summary: "" });

		expect(named(wrapper)).toBe("(No title)");
		expect(details(wrapper)).toContain("Dec 30, 2026");
	});

	it("shows the app's title as text, never as markup", async () => {
		const wrapper = await deleteCard({ ...DELETE_EVENT_TARGET, summary: "<img src=x onerror=alert(1)>" });

		expect(named(wrapper)).toBe("<img src=x onerror=alert(1)>");
		expect(wrapper.find(".delete-preview img").exists()).toBe(false);
	});
});

describe("Calendar delete_event: an event AR could not read", () => {
	it("keeps the id as its name and does not claim the event has guests", async () => {
		for (const [target, guestsLine] of [
			[undefined, "Any guests will be notified"],
			[{ ...DELETE_EVENT_TARGET, guests: null }, "Any guests will be notified"],
		]) {
			const wrapper = await deleteCard(target);

			expect(details(wrapper)).toContain(guestsLine);
		}
		expect(named(await deleteCard(undefined))).toBe(INPUT.eventId);
	});
});
