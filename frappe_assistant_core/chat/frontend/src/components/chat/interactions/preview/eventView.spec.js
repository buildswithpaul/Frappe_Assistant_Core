import { describe, it, expect } from "vitest";

import { eventView } from "./eventView";
import { CALENDAR_CREATE_EVENT } from "./previews.testdata";

// Intl spaces a range and its AM/PM with thin and narrow no-break spaces.
const plain = (text) => text.replace(/\s+/g, " ");
const view = (input, zone = "America/New_York") => {
	const result = eventView(input, { zone, locale: "en-US" });
	return { ...result, when: plain(result.when) };
};

describe("eventView: the demo's create_event", () => {
	it("shows the wall time in the event's own zone, whatever the user's zone", () => {
		const event = view(CALENDAR_CREATE_EVENT);
		expect(event.title).toBe("FAC connector test");
		expect(event.tile).toEqual({ month: "Dec", day: "3" });
		expect(event.when).toMatch(/^Thu · 5:00 – 5:15 PM (GMT\+5:30|IST)$/);
		expect(event.location).toBe("");
		expect(event.guests).toBe(0);
	});

	it("reads a time with no zone in the user's own zone", () => {
		const { timeZone, ...noZone } = CALENDAR_CREATE_EVENT;
		expect(timeZone).toBe("Asia/Kolkata");
		expect(view(noZone, "America/New_York").when).toMatch(/^Thu · 5:00 – 5:15 PM (EST|GMT-5)$/);
	});

	it("shows an exact instant in the event's zone", () => {
		const input = { ...CALENDAR_CREATE_EVENT, startTime: "2026-12-03T11:30:00Z", endTime: "2026-12-03T11:45:00Z" };
		expect(view(input).when).toMatch(/^Thu · 5:00 – 5:15 PM/);
	});

	it("falls back to the user's zone when the event names one that does not exist", () => {
		const input = { ...CALENDAR_CREATE_EVENT, timeZone: "Mars/Olympus_Mons" };
		expect(view(input, "UTC").when).toMatch(/^Thu · 5:00 – 5:15 PM UTC$/);
	});
});

describe("eventView: all-day, open-ended and long events", () => {
	it("says All day for an all-day event, with no zone", () => {
		const event = view({ ...CALENDAR_CREATE_EVENT, allDay: true, startTime: "2026-12-03T00:00:00", endTime: "2026-12-04T00:00:00" });
		expect(event.tile).toEqual({ month: "Dec", day: "3" });
		expect(event.when).toBe("Thu · All day");
	});

	it("reads a date-only start as all day", () => {
		const input = { summary: "Offsite", start: { date: "2026-12-03" }, end: { date: "2026-12-04" } };
		expect(view(input).when).toBe("Thu · All day");
	});

	// Google's all-day end.date is exclusive: 3-5 Dec arrives as start 3, end 6.
	it("shows a multi-day all-day event as its span, not its single start day", () => {
		const input = { summary: "Offsite", start: { date: "2026-12-03" }, end: { date: "2026-12-06" } };
		const event = view(input);
		expect(event.when).toBe("Dec 3 – 5 · All day");
		expect(event.tile).toEqual({ month: "Dec", day: "3" });
	});

	it("keeps a span across a month end, in the reader's locale", () => {
		const input = { summary: "Trip", start: { date: "2026-11-29" }, end: { date: "2026-12-03" } };
		expect(view(input).when).toBe("Nov 29 – Dec 2 · All day");
		const german = eventView(input, { zone: "Europe/Berlin", locale: "de-DE" });
		expect(plain(german.when)).toBe("29. Nov. – 2. Dez. · All day");
	});

	it("keeps a single all-day event as one day, with its weekday", () => {
		const input = { summary: "Holiday", start: { date: "2026-12-25" }, end: { date: "2026-12-26" } };
		expect(view(input).when).toBe("Fri · All day");
	});

	it("shows a timed event across several days with both days named", () => {
		const input = { ...CALENDAR_CREATE_EVENT, endTime: "2026-12-05T09:00:00" };
		expect(view(input).when).toMatch(/^Thu · Dec 3, 5:00 PM – Dec 5, 9:00 AM/);
	});

	it("shows only the start when the event has no end", () => {
		const input = { title: "Call", start: { dateTime: "2026-12-03T17:00:00", timeZone: "Asia/Kolkata" }, end: {} };
		expect(view(input).when).toMatch(/^Thu · 5:00 PM (GMT\+5:30|IST)$/);
	});

	it("names both days when the event runs past midnight", () => {
		const input = { ...CALENDAR_CREATE_EVENT, endTime: "2026-12-04T09:00:00" };
		expect(view(input).when).toMatch(/^Thu · Dec 3, 5:00 PM – Dec 4, 9:00 AM/);
	});

	it("shows a start it cannot read as given, with no date tile", () => {
		const event = view({ ...CALENDAR_CREATE_EVENT, startTime: "tomorrow at five" });
		expect(event.tile).toBeNull();
		expect(event.when).toBe("tomorrow at five");
	});
});

describe("eventView: where and who", () => {
	it("counts each guest once, from attendees and the older attendeeEmails", () => {
		const input = {
			...CALENDAR_CREATE_EVENT,
			location: "Board room, 4th floor",
			attendees: [{ email: "priya@x.com" }, { email: "chen@x.com", displayName: "Chen" }],
			attendeeEmails: ["chen@x.com", "arjun@x.com"],
		};
		const event = view(input);
		expect(event.location).toBe("Board room, 4th floor");
		expect(event.guests).toBe(3);
	});
});
