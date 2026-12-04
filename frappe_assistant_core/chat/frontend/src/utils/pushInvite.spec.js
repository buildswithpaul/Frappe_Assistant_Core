import { describe, it, expect } from "vitest";
import { canInvite, dismissInvite, inviteDismissed, waitsForApproval } from "./pushInvite";

const approval = (extra = {}) => ({ type: "interaction", status: "pending", interactionType: "approval", ...extra });

describe("waitsForApproval", () => {
	it("is true while the latest reply holds an unanswered approval card", () => {
		expect(waitsForApproval([{ role: "user" }, { role: "assistant", blocks: [approval()] }])).toBe(true);
	});

	it("is false once the card is answered, or for a question card", () => {
		expect(waitsForApproval([{ role: "assistant", blocks: [approval({ decision: "approve" })] }])).toBe(false);
		expect(waitsForApproval([{ role: "assistant", blocks: [approval({ interactionType: "text_input" })] }])).toBe(false);
	});

	it("looks at the latest reply only", () => {
		const old = { role: "assistant", blocks: [approval()] };
		expect(waitsForApproval([old, { role: "user" }, { role: "assistant", blocks: [] }])).toBe(false);
	});
});

describe("canInvite", () => {
	const ready = { support: "supported", enabled: false, permission: "default", controlled: true, dismissed: false };

	it("invites a FAC Chat page that can receive notifications and has none", () => {
		expect(canInvite(ready)).toBe(true);
	});

	it.each([
		["notifications are already on", { enabled: true }],
		["the browser has no push", { support: "unsupported" }],
		["an iPhone browser that needs the Home Screen app first", { support: "needs-install" }],
		["the user blocked notifications for the site", { permission: "denied" }],
		["a page FAC Chat's service worker does not run (Desk)", { controlled: false }],
		["the user said not now", { dismissed: true }],
	])("stays away when %s", (_why, change) => {
		expect(canInvite({ ...ready, ...change })).toBe(false);
	});
});

describe("not now", () => {
	function memoryStorage() {
		const items = new Map();
		return { getItem: (k) => items.get(k) ?? null, setItem: (k, v) => items.set(k, String(v)) };
	}

	it("is remembered on this device", () => {
		const storage = memoryStorage();
		expect(inviteDismissed(storage)).toBe(false);
		dismissInvite(storage);
		expect(inviteDismissed(storage)).toBe(true);
	});

	it("never throws where storage is unavailable", () => {
		const broken = {
			getItem: () => {
				throw new Error("SecurityError");
			},
			setItem: () => {
				throw new Error("SecurityError");
			},
		};
		expect(inviteDismissed(broken)).toBe(false);
		expect(() => dismissInvite(broken)).not.toThrow();
	});
});
