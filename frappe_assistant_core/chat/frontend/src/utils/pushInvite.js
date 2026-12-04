// When FAC Chat offers push notifications inside the chat. Notifications are opt-in per
// device (Settings › Notifications), so a user who never visits that page never learns
// they exist. The moment they matter is an approval card: FACO is waiting on the user.

import { isApprovalInteraction } from "@/stores/chat/interactionRegime";

const DISMISSED_KEY = "faco_push_invite_dismissed";

/** Whether the latest reply holds an approval card the user has not answered. */
export function waitsForApproval(messages = []) {
	const latest = [...messages].reverse().find((m) => m?.role === "assistant");
	return (latest?.blocks || []).some(
		(b) => b.type === "interaction" && b.status === "pending" && !b.decision && isApprovalInteraction(b.interactionType)
	);
}

/**
 * Whether to offer notifications on this page. `controlled`: FAC Chat's service worker
 * runs this page, which only /copilot pages have, so Desk's chat widget never offers.
 */
export function canInvite({ support, enabled, permission, controlled, dismissed }) {
	return support === "supported" && controlled && !enabled && permission !== "denied" && !dismissed;
}

export function inviteDismissed(storage = globalThis.localStorage) {
	try {
		return storage?.getItem(DISMISSED_KEY) === "1";
	} catch {
		return false;
	}
}

export function dismissInvite(storage = globalThis.localStorage) {
	try {
		storage?.setItem(DISMISSED_KEY, "1");
	} catch {
		// Private mode: the offer returns next time, which is harmless.
	}
}
