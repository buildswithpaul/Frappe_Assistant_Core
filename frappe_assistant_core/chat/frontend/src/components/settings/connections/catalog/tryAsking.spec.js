import { describe, expect, it } from "vitest";
import { tryAsking } from "./tryAsking";

describe("tryAsking", () => {
	it("known apps get their example; others the generic line", () => {
		const examples = {
			gmail: "Summarise my unread email from today",
			calendar: "Am I free on Thursday afternoon?",
			drive: "Find the latest sales deck in my Drive",
			docs: "Draft a project brief as a Google Doc",
			sheets: "Add this week's orders to the sales sheet",
			slides: "Outline a five-slide deck on our quarter",
			chat: "What did my team say in Google Chat today?",
			people: "Find a colleague's phone number in my contacts",
			"work-iq": "What's on my Outlook calendar tomorrow?",
			notion: "Find our onboarding checklist in Notion",
			linear: "Which Linear issues are assigned to me?",
			rovo: "Find the Confluence page about our release process",
			github: "Which pull requests are waiting for my review?",
			asana: "What's due this week in Asana?",
			stripe: "How much did we take in Stripe this month?",
			xero: "Which Xero invoices are overdue?",
		};
		for (const [appKey, example] of Object.entries(examples)) {
			expect(tryAsking(appKey, "Ignored")).toBe(example);
		}
		expect(tryAsking("acme-desk", "Acme Helpdesk")).toBe("What can you do in Acme Helpdesk?");
		expect(tryAsking(null, "Google Workspace")).toBe("What can you do in Google Workspace?");
		// An app key is data from AR, not a property name to look up on a plain object.
		expect(tryAsking("constructor", "Builder")).toBe("What can you do in Builder?");
	});
});
