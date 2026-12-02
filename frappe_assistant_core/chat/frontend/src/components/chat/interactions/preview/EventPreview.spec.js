import { mount } from "@vue/test-utils";
import { describe, it, expect } from "vitest";

import EventPreview from "./EventPreview.vue";
import { eventView } from "./eventView";
import { CALENDAR_CREATE_EVENT } from "./previews.testdata";

const mountEvent = (input) => mount(EventPreview, { props: eventView(input) });

describe("EventPreview: the demo's create_event", () => {
	it("shows a date tile, the event's title and when it happens", () => {
		const wrapper = mountEvent(CALENDAR_CREATE_EVENT);
		expect(wrapper.find('[data-test="event-month"]').text()).toBe("Dec");
		expect(wrapper.find('[data-test="event-day"]').text()).toBe("3");
		expect(wrapper.find(".event-title").text()).toBe("FAC connector test");
		expect(wrapper.find('[data-test="event-when"]').text()).toBe(eventView(CALENDAR_CREATE_EVENT).when);
	});

	it("leaves out the padded payload's empty location and guest list", () => {
		const wrapper = mountEvent(CALENDAR_CREATE_EVENT);
		expect(wrapper.find('[data-test="event-location"]').exists()).toBe(false);
		expect(wrapper.find('[data-test="event-guests"]').exists()).toBe(false);
		expect(wrapper.text()).not.toContain("AVAILABILITY_UNSPECIFIED");
	});

	it("shows the location and how many guests are invited", () => {
		const input = { ...CALENDAR_CREATE_EVENT, location: "Board room", attendees: [{ email: "a@x.com" }, { email: "b@x.com" }] };
		const wrapper = mountEvent(input);
		expect(wrapper.find('[data-test="event-location"]').text()).toBe("Board room");
		expect(wrapper.find('[data-test="event-guests"]').text()).toBe("2 guests");
		const one = mountEvent({ ...input, attendees: [{ email: "a@x.com" }] });
		expect(one.find('[data-test="event-guests"]').text()).toBe("1 guest");
	});

	it("says All day for an all-day event", () => {
		const wrapper = mountEvent({ ...CALENDAR_CREATE_EVENT, allDay: true });
		expect(wrapper.find('[data-test="event-when"]').text()).toContain("All day");
	});

	it("drops the tile, not the time, when the start cannot be read", () => {
		const wrapper = mountEvent({ ...CALENDAR_CREATE_EVENT, startTime: "tomorrow at five" });
		expect(wrapper.find('[data-test="event-month"]').exists()).toBe(false);
		expect(wrapper.find('[data-test="event-when"]').text()).toBe("tomorrow at five");
	});
});
