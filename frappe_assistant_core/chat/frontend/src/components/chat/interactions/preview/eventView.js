/**
 * The event preview's data (approval-cards spec §5.2): its title, a date tile, when it happens, where,
 * and how many guests.
 *
 * Google's create_event takes `startTime`/`endTime` as wall times with no offset, in the event's
 * `timeZone`, or the user's own when it names none; an offset, when given, is an exact instant. The
 * Calendar API's `start`/`end` objects carry `dateTime` (or `date` for an all-day event) and their
 * own `timeZone`. Either way the preview shows the time in the event's zone, and names the zone.
 */

import { __ } from "@/utils/i18n";

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const WALL_TIME = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?)?$/;
const TIME = { hour: "numeric", minute: "2-digit" };
// The day beside a date tile, and the whole date where the line stands alone.
const WEEKDAY = { weekday: "short" };
const FULL_DATE = { weekday: "short", month: "short", day: "numeric", year: "numeric" };

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const hasText = (value) => typeof value === "string" && value.trim() !== "";

function isZone(zone) {
	if (!hasText(zone)) return false;
	try {
		new Intl.DateTimeFormat(undefined, { timeZone: zone });
		return true;
	} catch {
		return false;
	}
}

// How far `zone`'s clock is ahead of UTC at `instant`, in milliseconds.
function zoneOffset(instant, zone) {
	const parts = new Intl.DateTimeFormat("en-US", {
		timeZone: zone,
		hourCycle: "h23",
		year: "numeric",
		month: "numeric",
		day: "numeric",
		hour: "numeric",
		minute: "numeric",
		second: "numeric",
	}).formatToParts(instant);
	const part = (type) => Number(parts.find((p) => p.type === type).value);
	const wall = Date.UTC(part("year"), part("month") - 1, part("day"), part("hour"), part("minute"), part("second"));
	return wall - Math.floor(instant / 1000) * 1000;
}

// The instant a wall time in `zone` names; the second pass settles a time next to a DST change.
function wallToInstant(match, zone) {
	const [, year, month, day, hour = 0, minute = 0, second = 0] = match.map((part) => (part === undefined ? undefined : Number(part)));
	const wall = Date.UTC(year, month - 1, day, hour, minute, second);
	const first = wall - zoneOffset(wall, zone);
	return new Date(wall - zoneOffset(first, zone));
}

function toInstant(text, zone) {
	if (!hasText(text)) return null;
	const wall = WALL_TIME.exec(text.trim());
	if (wall) return wallToInstant(wall, zone);
	const instant = new Date(text);
	return Number.isNaN(instant.getTime()) ? null : instant;
}

// `start`/`end` objects, else `startTime`/`endTime`.
function endpoint(input, key) {
	const object = input[key];
	if (isObject(object)) return { text: object.dateTime || object.date, zone: object.timeZone };
	return { text: input[`${key}Time`], zone: null };
}

function guestCount(input) {
	const attendees = Array.isArray(input.attendees) ? input.attendees : [];
	const older = Array.isArray(input.attendeeEmails) ? input.attendeeEmails : [];
	const keys = [...attendees, ...older].map((guest) => (isObject(guest) ? guest.email || guest.displayName : guest));
	return new Set(keys.filter(hasText).map((key) => key.trim().toLowerCase())).size;
}

// The last day an all-day event covers, as a date string. Google's end date is exclusive (3-5 Dec
// arrives as start 3, end 6), as is an end at midnight; any other end time is that day itself.
function lastAllDayDate(endText) {
	const match = WALL_TIME.exec(String(endText ?? "").trim());
	if (!match) return null;
	const [, year, month, day, hour = "00", minute = "00", second = "00"] = match;
	const exclusive = Number(hour) + Number(minute) + Number(second) === 0;
	const last = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day) - (exclusive ? 1 : 0)));
	return last.toISOString().slice(0, 10);
}

function whenLine(start, end, allDay, zone, locale, dated) {
	const format = (options) => new Intl.DateTimeFormat(locale, { ...options, timeZone: zone });
	const weekday = format(dated ? FULL_DATE : WEEKDAY).format(start);
	if (allDay) {
		const span = { month: "short", day: "numeric", ...(dated && { year: "numeric" }) };
		const range = end && end > start ? format(span).formatRange(start, end) : "";
		// One day keeps its weekday; a span names its days instead.
		const sameDay = !range || format({ dateStyle: "short" }).format(start) === format({ dateStyle: "short" }).format(end);
		return `${sameDay ? weekday : range} · ${__("All day")}`;
	}
	const day = format({ year: "numeric", month: "numeric", day: "numeric" });
	let time = format(TIME).format(start);
	if (end && end > start) {
		const sameDay = day.format(start) === day.format(end);
		time = format(sameDay ? TIME : { month: "short", day: "numeric", ...TIME }).formatRange(start, end);
	}
	const zoneName = format({ timeZoneName: "short" }).formatToParts(start).find((p) => p.type === "timeZoneName")?.value;
	return `${weekday} · ${time}${zoneName ? ` ${zoneName}` : ""}`;
}

/**
 * `{title, tile, when, location, guests}` for an event input. `tile` is `{month, day}`, or null
 * when the start can't be read, and `when` is then the start as given. `zone` is the user's own
 * zone and `locale` the reader's; both default to the browser's. `dated` puts the whole date in
 * `when`, for a card with no date tile.
 */
export function eventView(input, { zone: userZone, locale, dated = false } = {}) {
	const source = isObject(input) ? input : {};
	const start = endpoint(source, "start");
	const end = endpoint(source, "end");
	const fallbackZone = isZone(userZone) ? userZone : Intl.DateTimeFormat().resolvedOptions().timeZone;
	const zone = [start.zone, source.timeZone].find(isZone) || fallbackZone;
	const startAt = toInstant(start.text, zone);
	const view = {
		title: [source.summary, source.title].find(hasText) || "",
		tile: null,
		when: hasText(start.text) ? start.text : "",
		location: hasText(source.location) ? source.location : "",
		guests: guestCount(source),
	};
	if (!startAt) return view;
	const allDay = source.allDay === true || DATE_ONLY.test(String(start.text).trim());
	const format = (options) => new Intl.DateTimeFormat(locale, { ...options, timeZone: zone }).format(startAt);
	view.tile = { month: format({ month: "short" }), day: format({ day: "numeric" }) };
	const endAt = allDay ? toInstant(lastAllDayDate(end.text), zone) : toInstant(end.text, zone);
	view.when = whenLine(startAt, endAt, allDay, zone, locale, dated);
	return view;
}

/** When an event AR read from the app happens, with its date; a series says it goes whole. */
export function eventWhen(event) {
	const { when } = eventView(event, { dated: true });
	return event.recurring ? __("Every event in this repeating series, from {0}", [when]) : when;
}
