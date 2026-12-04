import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("@/api/client", () => ({
	api: {
		push: {
			status: vi.fn(),
			key: vi.fn(),
			subscribe: vi.fn(),
			unsubscribe: vi.fn(),
			presence: vi.fn(),
		},
	},
}));
vi.mock("@/utils/pushDevice", () => ({
	pushSupport: vi.fn(() => "supported"),
	currentSubscription: vi.fn(),
	subscribeDevice: vi.fn(),
	deviceLabel: vi.fn(() => "Android · Chrome"),
}));

import { api } from "@/api/client";
import { currentSubscription, subscribeDevice } from "@/utils/pushDevice";
import {
	PRESENCE_HEARTBEAT_MS,
	_resetPushStateForTests,
	forgetDeviceOnSignOut,
	startPresence,
	startPresenceIfSubscribed,
	usePushNotifications,
} from "./usePushNotifications";

const sub = (endpoint = "https://fcm.googleapis.com/x") => ({
	endpoint,
	toJSON: () => ({ endpoint, keys: { p256dh: "p", auth: "a" } }),
	unsubscribe: vi.fn().mockResolvedValue(true),
});

function setPermission(result) {
	globalThis.Notification = { permission: result, requestPermission: vi.fn().mockResolvedValue(result) };
}

beforeEach(() => {
	_resetPushStateForTests();
	vi.clearAllMocks();
	api.push.key.mockResolvedValue({ public_key: "AQID" });
	api.push.subscribe.mockResolvedValue({ devices: 1 });
	api.push.unsubscribe.mockResolvedValue({ devices: 0 });
});

afterEach(() => {
	delete globalThis.Notification;
	vi.useRealTimers();
});

describe("turning notifications on", () => {
	it("asks permission, subscribes with the site's key and tells the server", async () => {
		setPermission("granted");
		const device = sub();
		subscribeDevice.mockResolvedValue(device);
		const push = usePushNotifications();

		await push.enable();

		expect(subscribeDevice).toHaveBeenCalledWith("AQID");
		expect(api.push.subscribe).toHaveBeenCalledWith(device.toJSON(), "Android · Chrome");
		expect(push.enabled.value).toBe(true);
	});

	it("explains a refusal and subscribes nothing", async () => {
		setPermission("denied");
		const push = usePushNotifications();

		await push.enable();

		expect(push.problem.value).toBe("blocked");
		expect(subscribeDevice).not.toHaveBeenCalled();
		expect(push.enabled.value).toBe(false);
	});

	it("reports a failure instead of looking switched on", async () => {
		setPermission("granted");
		subscribeDevice.mockRejectedValue(new Error("AbortError"));
		const push = usePushNotifications();

		await push.enable();

		expect(push.problem.value).toBe("failed");
		expect(push.enabled.value).toBe(false);
	});
});

describe("turning notifications off", () => {
	it("forgets the device on the server and in the browser", async () => {
		const device = sub();
		currentSubscription.mockResolvedValue(device);
		const push = usePushNotifications();

		await push.disable();

		expect(api.push.unsubscribe).toHaveBeenCalledWith(device.endpoint);
		expect(device.unsubscribe).toHaveBeenCalled();
		expect(push.enabled.value).toBe(false);
	});
});

describe("opening the settings page", () => {
	it("shows a device that already receives notifications as on, and refreshes the server's copy", async () => {
		setPermission("granted");
		currentSubscription.mockResolvedValue(sub());
		const push = usePushNotifications();

		await push.refresh();

		expect(push.enabled.value).toBe(true);
		expect(api.push.subscribe).toHaveBeenCalled();
	});

	it("holds the switch while it checks, so a tap cannot race the re-registration", async () => {
		setPermission("granted");
		let finish;
		currentSubscription.mockReturnValue(new Promise((resolve) => (finish = resolve)));
		const push = usePushNotifications();

		const refreshing = push.refresh();
		expect(push.busy.value).toBe(true);
		finish(sub());
		await refreshing;
		expect(push.busy.value).toBe(false);
	});
});

describe("presence", () => {
	function fakeScreen(hidden) {
		const listeners = {};
		const doc = { hidden, addEventListener: (type, fn) => (listeners[type] = fn) };
		const win = {
			crypto: { randomUUID: () => "client-1" },
			addEventListener: (type, fn) => (listeners[type] = fn),
			setInterval: (...args) => setInterval(...args),
			clearInterval: (id) => clearInterval(id),
		};
		return { doc, win, listeners };
	}

	it("reports on view at once, then every minute while on view", () => {
		vi.useFakeTimers();
		const { doc, win } = fakeScreen(false);
		startPresence({ doc, win });
		expect(api.push.presence).toHaveBeenLastCalledWith("client-1", true);

		vi.advanceTimersByTime(PRESENCE_HEARTBEAT_MS);
		expect(api.push.presence).toHaveBeenCalledTimes(2);
	});

	it("reports leaving the screen and stops the heartbeat", () => {
		vi.useFakeTimers();
		const { doc, win, listeners } = fakeScreen(false);
		startPresence({ doc, win });

		doc.hidden = true;
		listeners.visibilitychange();
		expect(api.push.presence).toHaveBeenLastCalledWith("client-1", false);

		const calls = api.push.presence.mock.calls.length;
		vi.advanceTimersByTime(PRESENCE_HEARTBEAT_MS * 3);
		expect(api.push.presence).toHaveBeenCalledTimes(calls);
	});

	it("does not report at all for a user with no device receiving pushes", async () => {
		api.push.status.mockResolvedValue({ available: true, devices: 0 });
		await startPresenceIfSubscribed();
		expect(api.push.presence).not.toHaveBeenCalled();
	});
});

describe("signing out", () => {
	it("stops this device's notifications for the user", async () => {
		const device = sub();
		currentSubscription.mockResolvedValue(device);
		await forgetDeviceOnSignOut();
		expect(api.push.unsubscribe).toHaveBeenCalledWith(device.endpoint);
		expect(device.unsubscribe).toHaveBeenCalled();
	});

	it("never holds sign-out up for long", async () => {
		vi.useFakeTimers();
		currentSubscription.mockReturnValue(new Promise(() => {}));
		const done = forgetDeviceOnSignOut({ timeoutMs: 2000 });
		vi.advanceTimersByTime(2000);
		await expect(done).resolves.toBeUndefined();
	});
});
