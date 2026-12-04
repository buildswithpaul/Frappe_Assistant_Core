// This device's side of push notifications: whether it can receive them, its current
// subscription, and subscribing with the site's key. The server side is chat/push_alerts.py.

const SW_SCOPE = "/copilot/";

/**
 * Whether this device can receive push notifications.
 *   "supported"     — ask for permission and subscribe
 *   "needs-install" — iPhone/iPad in Safari: only the Home Screen app gets push
 *   "unsupported"   — this browser has no Web Push
 */
export function pushSupport({ win = globalThis.window, nav = globalThis.navigator } = {}) {
	const hasPush = Boolean(nav?.serviceWorker) && "PushManager" in win && "Notification" in win;
	if (hasPush) return "supported";
	return isIosBrowser({ win, nav }) ? "needs-install" : "unsupported";
}

/**
 * iPhones and iPads that ask for the desktop site, the Home Screen app included, send a
 * Mac user agent. No Mac has a touch screen, so touch points give them away.
 */
function isAppleTouchDevice(nav) {
	const userAgent = nav?.userAgent || "";
	return /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && nav?.maxTouchPoints > 1);
}

function isIosBrowser({ win, nav }) {
	const ios = isAppleTouchDevice(nav);
	const installed = win?.matchMedia?.("(display-mode: standalone)").matches || nav?.standalone === true;
	return ios && !installed;
}

/** A VAPID public key (base64url) as the byte array pushManager.subscribe expects. */
export function applicationServerKey(base64url) {
	const padded = base64url.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (base64url.length % 4)) % 4);
	return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
}

/** "Android · Chrome", so the user can tell their devices apart. */
export function deviceLabel(nav = globalThis.navigator) {
	const userAgent = nav?.userAgent || "";
	const platform = isAppleTouchDevice(nav)
		? "iOS"
		: [
				[/Android/, "Android"],
				[/Windows/, "Windows"],
				[/Mac OS X|Macintosh/, "macOS"],
				[/Linux/, "Linux"],
			].find(([re]) => re.test(userAgent))?.[1] || "";
	const browser =
		[
			[/Edg\//, "Edge"],
			[/Firefox\//, "Firefox"],
			[/Chrome\//, "Chrome"],
			[/Safari\//, "Safari"],
		].find(([re]) => re.test(userAgent))?.[1] || "";
	return [platform, browser].filter(Boolean).join(" · ");
}

async function registration(nav) {
	return (await nav.serviceWorker.getRegistration(SW_SCOPE)) || null;
}

/** This device's push subscription, or null. */
export async function currentSubscription(nav = globalThis.navigator) {
	const reg = await registration(nav);
	return reg ? reg.pushManager.getSubscription() : null;
}

/**
 * Subscribe this device with the site's key. A subscription made with an older key
 * (the site's keys were replaced) is dropped first: the browser refuses a second key.
 */
export async function subscribeDevice(publicKey, nav = globalThis.navigator) {
	const reg = await registration(nav);
	if (!reg) throw new Error("FAC Chat's service worker is not running.");
	const key = applicationServerKey(publicKey);
	const existing = await reg.pushManager.getSubscription();
	if (existing && !sameKey(existing.options?.applicationServerKey, key)) await existing.unsubscribe();
	return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
}

function sameKey(buffer, key) {
	if (!buffer) return false;
	const bytes = new Uint8Array(buffer);
	return bytes.length === key.length && bytes.every((b, i) => b === key[i]);
}
