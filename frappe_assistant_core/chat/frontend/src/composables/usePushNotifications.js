import { ref } from "vue";
import { api } from "@/api/client";
import { currentSubscription, deviceLabel, pushSupport, subscribeDevice } from "@/utils/pushDevice";

/** While on view, a screen re-reports this often (the server forgets it after 90 s). */
export const PRESENCE_HEARTBEAT_MS = 60_000;

// One state for the whole app: the settings card and the presence reports share it.
const support = ref("unsupported");
const enabled = ref(false);
const busy = ref(false);
const problem = ref("");
let presenceStarted = false;

/**
 * Push notifications on this device: FACO tells a user who is away that it needs an
 * approval or that a reply failed. See chat/push_alerts.py for when and what.
 */
export function usePushNotifications() {
	async function refresh() {
		support.value = pushSupport();
		if (support.value !== "supported") return;
		// Busy while checking, so a tap cannot race the re-registration below.
		busy.value = true;
		try {
			const subscription = await currentSubscription().catch(() => null);
			enabled.value = Boolean(subscription) && Notification.permission === "granted";
			if (enabled.value) {
				// Keeps the server's copy current: browsers can rotate a subscription.
				await api.push.subscribe(subscription.toJSON(), deviceLabel()).catch(() => {});
				startPresence();
			}
		} finally {
			busy.value = false;
		}
	}

	async function enable() {
		problem.value = "";
		busy.value = true;
		try {
			const permission = await Notification.requestPermission();
			if (permission !== "granted") {
				problem.value = "blocked";
				return;
			}
			const { public_key: publicKey } = await api.push.key();
			const subscription = await subscribeDevice(publicKey);
			await api.push.subscribe(subscription.toJSON(), deviceLabel());
			enabled.value = true;
			startPresence();
		} catch {
			problem.value = "failed";
		} finally {
			busy.value = false;
		}
	}

	async function disable() {
		problem.value = "";
		busy.value = true;
		try {
			const subscription = await currentSubscription();
			if (subscription) {
				await api.push.unsubscribe(subscription.endpoint);
				await subscription.unsubscribe();
			}
			enabled.value = false;
		} catch {
			problem.value = "failed";
		} finally {
			busy.value = false;
		}
	}

	return { support, enabled, busy, problem, refresh, enable, disable };
}

/**
 * Report while this screen is on view, so nothing is pushed to a user who is already
 * looking at FAC Chat. Started only once the user has a device that receives pushes.
 */
export function startPresence({ doc = globalThis.document, win = globalThis.window } = {}) {
	if (presenceStarted) return;
	presenceStarted = true;
	const clientId = win.crypto?.randomUUID?.() || String(Math.random()).slice(2);
	let timer = null;

	const report = (visible) => api.push.presence(clientId, visible);
	function onVisibility() {
		const visible = !doc.hidden;
		report(visible);
		win.clearInterval(timer);
		timer = visible ? win.setInterval(() => report(true), PRESENCE_HEARTBEAT_MS) : null;
	}
	doc.addEventListener("visibilitychange", onVisibility);
	win.addEventListener("pagehide", () => report(false));
	onVisibility();
}

/** Start presence at app start when any of the user's devices receives pushes. */
export async function startPresenceIfSubscribed() {
	try {
		const status = await api.push.status();
		if (status?.available && status.devices > 0) startPresence();
	} catch {
		// Chat off or no access: nothing to report.
	}
}

/** Test seam: module state survives between specs otherwise. */
export function _resetPushStateForTests() {
	support.value = "unsupported";
	enabled.value = false;
	busy.value = false;
	problem.value = "";
	presenceStarted = false;
}

/**
 * Signing out stops this device's notifications for the user, so a shared phone does
 * not keep showing the last person's chat titles. Bounded, so it never holds up sign-out.
 */
export async function forgetDeviceOnSignOut({ timeoutMs = 2000 } = {}) {
	const forget = (async () => {
		const subscription = await currentSubscription();
		if (!subscription) return;
		await api.push.unsubscribe(subscription.endpoint);
		await subscription.unsubscribe();
	})().catch(() => {});
	await Promise.race([forget, new Promise((resolve) => setTimeout(resolve, timeoutMs))]);
}
