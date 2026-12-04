/**
 * The question the panel's Done step suggests trying first, per app key. Each is a literal
 * __() call so it extracts for translation.
 */

import { __ } from "@/utils/i18n";

// A Map, not an object literal: an app key is AR's data, and "constructor" must not find a method.
const EXAMPLES = new Map([
	["gmail", () => __("Summarise my unread email from today")],
	["calendar", () => __("Am I free on Thursday afternoon?")],
	["drive", () => __("Find the latest sales deck in my Drive")],
	["docs", () => __("Draft a project brief as a Google Doc")],
	["sheets", () => __("Add this week's orders to the sales sheet")],
	["slides", () => __("Outline a five-slide deck on our quarter")],
	["chat", () => __("What did my team say in Google Chat today?")],
	["people", () => __("Find a colleague's phone number in my contacts")],
	["work-iq", () => __("What's on my Outlook calendar tomorrow?")],
	["notion", () => __("Find our onboarding checklist in Notion")],
	["linear", () => __("Which Linear issues are assigned to me?")],
	["rovo", () => __("Find the Confluence page about our release process")],
	["github", () => __("Which pull requests are waiting for my review?")],
	["asana", () => __("What's due this week in Asana?")],
	["stripe", () => __("How much did we take in Stripe this month?")],
	["xero", () => __("Which Xero invoices are overdue?")],
]);

export function tryAsking(appKey, appName) {
	const example = EXAMPLES.get(appKey);
	return example ? example() : __("What can you do in {0}?", [appName]);
}
