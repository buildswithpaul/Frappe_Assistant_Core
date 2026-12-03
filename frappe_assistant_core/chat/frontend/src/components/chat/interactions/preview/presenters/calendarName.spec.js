import { describe, expect, it } from "vitest";
import { calendarName } from "./calendar.js";

describe("calendarName", () => {
	it("names the main calendar and a person's address", () => {
		expect(calendarName("primary")).toBe("Your main calendar");
		expect(calendarName("ana@example.com")).toBe("ana@example.com");
	});

	it("hides Google's generated calendar ids", () => {
		expect(calendarName("c_abc123@group.calendar.google.com")).toBeNull();
		expect(calendarName("en.indian#holiday@group.v.calendar.google.com")).toBeNull();
		expect(calendarName("x@calendar.google.com")).toBeNull();
	});

	it("keeps an address whose domain only ends in the same letters", () => {
		expect(calendarName("ana@mycalendar.google.com.example")).toBe("ana@mycalendar.google.com.example");
		expect(calendarName("ana@notcalendar.google.com")).toBe("ana@notcalendar.google.com");
	});
});
