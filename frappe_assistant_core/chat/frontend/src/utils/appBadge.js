/**
 * A dot on the installed app's icon while an approval waits for the user, the way a
 * messaging app marks unread messages. A dot rather than a count: the page only knows the
 * open conversation, not approvals waiting elsewhere. Only installed apps show a badge;
 * elsewhere the call is a no-op, and a browser that refuses it (iOS before notifications
 * are allowed) is ignored.
 *
 * @param {boolean} pending
 * @param {Navigator} [nav] injectable for tests
 */
export function showApprovalBadge(pending, nav = globalThis.navigator) {
	const call = pending ? nav?.setAppBadge : nav?.clearAppBadge;
	if (typeof call !== "function") return;
	try {
		Promise.resolve(call.call(nav)).catch(() => {});
	} catch {
		// Synchronous refusal in some browsers: the badge is a nicety.
	}
}
