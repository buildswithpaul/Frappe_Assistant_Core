// A tapped push notification (sw.js) asks an already-open FAC Chat window to show the
// conversation. Moving the router keeps the app running instead of reloading it.

export const NOTIFICATION_OPEN_MESSAGE = "fac-chat:open";
const APP_BASE = "/copilot";

/** The in-app route for a notification URL, or null for anything outside the app. */
export function routeForNotification(url, origin = globalThis.location?.origin) {
	let parsed;
	try {
		parsed = new URL(url, origin);
	} catch {
		return null;
	}
	if (parsed.origin !== origin || !parsed.pathname.startsWith(`${APP_BASE}/`)) return null;
	return parsed.pathname.slice(APP_BASE.length) + parsed.search;
}

/**
 * @param {import('vue-router').Router} router
 * @param {{ container?: ServiceWorkerContainer, origin?: string }} [env] injectable for tests
 */
export function listenForNotificationOpens(
	router,
	{ container = globalThis.navigator?.serviceWorker, origin = globalThis.location?.origin } = {}
) {
	container?.addEventListener("message", (event) => {
		if (event.data?.type !== NOTIFICATION_OPEN_MESSAGE) return;
		const route = routeForNotification(event.data.url, origin);
		if (route) router.push(route);
	});
}
