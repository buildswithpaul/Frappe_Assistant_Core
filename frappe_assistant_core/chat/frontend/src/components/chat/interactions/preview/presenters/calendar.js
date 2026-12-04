/**
 * Google Calendar's update_event and delete_event as a card says them. Shapes from the Calendar MCP
 * tool definitions: update_event {eventId, calendarId, summary, description, startTime, availability,
 * notificationLevel, addedAttendees, ...} where "fields that are not set will not be updated", and
 * delete_event {eventId, calendarId, notificationLevel}.
 *
 * AR's call arrives padded with every schema key ("", false, [], availability AVAILABILITY_UNSPECIFIED,
 * visibility "default"); those set nothing, so only the fields with a real value are changes.
 */
import { htmlText } from "@/utils/htmlText";
import { __ } from "@/utils/i18n";
import { fieldLabel } from "@/utils/toolLabel";
import { isEmptyValue, isUnsetEnum } from "../../detailFields";
import { displayValue } from "../../helpers";
import { changeRow, describedAs, hasText, isObject, rowsBody } from "./shared";

// Keys the card says in its own way, or that name the event rather than change it.
const NOT_CHANGES = new Set(["eventId", "calendarId", "notificationLevel"]);
const LABELS = {
	summary: () => __("Title"),
	startTime: () => __("Starts"),
	endTime: () => __("Ends"),
	availability: () => __("Show as"),
	colorId: () => __("Colour"),
};
// Enum values in words, by field: a free-text field that says "public" stays as written.
const ENUMS = {
	availability: { AVAILABILITY_BUSY: () => __("Busy"), AVAILABILITY_FREE: () => __("Free") },
	visibility: { public: () => __("Public"), private: () => __("Private") },
};

const person = (guest) => (isObject(guest) ? guest.email || guest.displayName : guest);

// A field's new value as words, or null when the call leaves the field as it is. Only an enum's own
// sentinel counts as unset: free text is shown whatever it says.
function newValue(key, value) {
	if (isEmptyValue(value) || isUnsetEnum(key, value) || (key === "visibility" && value === "default")) return null;
	if (value === true) return __("Yes");
	if (Array.isArray(value)) {
		const items = value.map((item) => (isObject(item) ? person(item) || item.title || item.fileUrl : item));
		return items.filter(hasText).join(", ") || __("{0} items", [value.length]);
	}
	if (Object.hasOwn(ENUMS, key) && Object.hasOwn(ENUMS[key], value)) return ENUMS[key][value]();
	if (key === "description") return htmlText(value);
	return displayValue(key, value);
}

/** The calendar a call names, when a person would recognise it: "primary", or an address. */
export function calendarName(id) {
	if (id === "primary") return __("Your main calendar");
	if (!hasText(id) || !/^[^@\s]+@[^@\s]+$/.test(id)) return null;
	return isGoogleCalendarId(id.split("@")[1]) ? null : id;
}

// Shared and holiday calendars have ids like "x@group.calendar.google.com": not a name a person knows.
function isGoogleCalendarId(domain) {
	return domain === "calendar.google.com" || domain.endsWith(".calendar.google.com");
}

// Who hears of the change. A delete that leaves the level unset notifies every guest, so it says so;
// an update says only what the call sets.
function notifyLine(level, deleting = false) {
	if (level === "NONE") return __("Guests won't be notified");
	if (level === "EXTERNAL_ONLY") return __("Only guests outside your organisation are notified");
	const unset = level === undefined || level === null || level === "" || isUnsetEnum("notificationLevel", level);
	return level === "ALL" || (deleting && unset) ? __("Guests will be notified") : null;
}

const labelOf = (field) => (Object.hasOwn(LABELS, field) ? LABELS[field]() : fieldLabel(field));
const yesNo = (value) => (value ? __("Yes") : __("No"));

// A group of on/off settings (guestPermissions) is one row with every flag the call sends, off ones
// too: an "off" is a setting the call makes, not padding to drop.
function flagsRow(key, flags) {
	const said = flags.map(([field, value]) => __("{0}: {1}", [labelOf(field), yesNo(value)]));
	return changeRow(key, labelOf(key), said.join(", "));
}

/**
 * `[{field, label, after}]`: what an update_event changes. A nested setting's label names its group
 * ("Reminders: Minutes"), so a nested `summary` never reads as the event's Title.
 */
export function eventChanges(input) {
	const rows = [];
	for (const [key, value] of Object.entries(input)) {
		if (NOT_CHANGES.has(key)) continue;
		if (!isObject(value)) {
			const after = newValue(key, value);
			if (after !== null) rows.push(changeRow(key, labelOf(key), after));
			continue;
		}
		const entries = Object.entries(value);
		if (entries.length && entries.every(([, setting]) => typeof setting === "boolean")) {
			rows.push(flagsRow(key, entries));
			continue;
		}
		for (const [field, setting] of entries) {
			const after = newValue(field, setting);
			if (after !== null) rows.push(changeRow(`${key}.${field}`, __("{0}: {1}", [labelOf(key), labelOf(field)]), after));
		}
	}
	return rows;
}

function facts(input, deleting = false) {
	const calendar = calendarName(input.calendarId);
	const notify = notifyLine(input.notificationLevel, deleting);
	return [
		calendar && changeRow("calendarId", __("Calendar"), calendar, true),
		notify && changeRow("notificationLevel", __("Guests"), notify, true),
	].filter(Boolean);
}

const updateEvent = (input, { app }) => ({
	frame: { title: __("Change an event in your calendar"), consequence: __("FACO will change this event in {0}", [app]) },
	body: rowsBody([...eventChanges(input), ...facts(input)]),
});

// The event id is what the call deletes, so it is the struck name (deleteTile's rule).
function deleteEvent(input) {
	const label = [input.summary, input.title].find(hasText);
	const details = [label && describedAs(label), ...facts(input, true).map((row) => row.after)].filter(Boolean);
	return {
		frame: { title: __("Delete an event from your calendar") },
		body: { component: "delete", props: { identifier: input.eventId, details, trash: false } },
	};
}

const withEvent = (present) => (input, context) => (hasText(input.eventId) ? present(input, context) : null);
// An update that sets the title and both times, and nothing else, reads best as the event itself
// (EventPreview, which shows no added guest, notification level or description).
const EVENT_KEYS = new Set(["eventId", "calendarId", "summary", "startTime", "endTime", "timeZone"]);
function wholeEvent(input) {
	if (!hasText(input.summary) || !hasText(input.startTime) || !hasText(input.endTime)) return false;
	const rest = Object.fromEntries(Object.entries(input).filter(([key]) => !EVENT_KEYS.has(key)));
	return eventChanges(rest).length === 0 && facts(rest).length === 0;
}

export const CALENDAR_PRESENTERS = {
	update_event: withEvent((input, context) => (wholeEvent(input) ? null : updateEvent(input, context))),
	delete_event: withEvent(deleteEvent),
};
