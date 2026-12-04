import { describe, it, expect, vi } from "vitest";
import { applicationServerKey, deviceLabel, pushSupport, subscribeDevice } from "./pushDevice";

const IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1";
// What an iPhone's Home Screen app sent the demo site: Safari had asked for the desktop site.
const IPHONE_DESKTOP_UA =
	"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Safari/605.1.15";
const ANDROID_UA = "Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36";

function browser({ push = true, userAgent = ANDROID_UA, standalone = false } = {}) {
	const win = { matchMedia: () => ({ matches: standalone }) };
	if (push) Object.assign(win, { PushManager: function () {}, Notification: function () {} });
	return { win, nav: { serviceWorker: push ? {} : undefined, userAgent } };
}

describe("pushSupport", () => {
	it("offers push where the browser has it", () => {
		expect(pushSupport(browser())).toBe("supported");
	});

	it("asks iPhone users to install first: Safari gives push only to Home Screen apps", () => {
		expect(pushSupport(browser({ push: false, userAgent: IPHONE_UA }))).toBe("needs-install");
	});

	it("says so plainly where there is no push at all", () => {
		expect(pushSupport(browser({ push: false }))).toBe("unsupported");
	});
});

describe("applicationServerKey", () => {
	it("decodes a base64url key, padding included", () => {
		const bytes = Uint8Array.from({ length: 65 }, (_, i) => (i * 7) % 256);
		const b64url = btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
		expect(Array.from(applicationServerKey(b64url))).toEqual(Array.from(bytes));
	});
});

describe("deviceLabel", () => {
	it("names platform and browser", () => {
		expect(deviceLabel({ userAgent: ANDROID_UA })).toBe("Android · Chrome");
		expect(deviceLabel({ userAgent: IPHONE_UA, maxTouchPoints: 5 })).toBe("iOS · Safari");
	});

	it("names an iPhone that sends a Mac user agent as iOS, by its touch screen", () => {
		expect(deviceLabel({ userAgent: IPHONE_DESKTOP_UA, maxTouchPoints: 5 })).toBe("iOS · Safari");
	});

	it("still names a Mac as macOS: it has no touch screen", () => {
		expect(deviceLabel({ userAgent: IPHONE_DESKTOP_UA, maxTouchPoints: 0 })).toBe("macOS · Safari");
	});
});

describe("subscribeDevice", () => {
	const KEY = "AQID"; // bytes 1, 2, 3

	function navWith(existing) {
		const pushManager = {
			getSubscription: vi.fn().mockResolvedValue(existing),
			subscribe: vi.fn().mockResolvedValue({ endpoint: "https://fcm.googleapis.com/x" }),
		};
		return { pushManager, nav: { serviceWorker: { getRegistration: vi.fn().mockResolvedValue({ pushManager }) } } };
	}

	it("subscribes with the site's key, visible notifications only", async () => {
		const { nav, pushManager } = navWith(null);
		await subscribeDevice(KEY, nav);
		const options = pushManager.subscribe.mock.calls[0][0];
		expect(options.userVisibleOnly).toBe(true);
		expect(Array.from(options.applicationServerKey)).toEqual([1, 2, 3]);
	});

	it("drops a subscription made with the site's old key first", async () => {
		const stale = { options: { applicationServerKey: new Uint8Array([9, 9, 9]).buffer }, unsubscribe: vi.fn() };
		const { nav } = navWith(stale);
		await subscribeDevice(KEY, nav);
		expect(stale.unsubscribe).toHaveBeenCalled();
	});

	it("keeps a subscription already made with the current key", async () => {
		const current = { options: { applicationServerKey: new Uint8Array([1, 2, 3]).buffer }, unsubscribe: vi.fn() };
		const { nav } = navWith(current);
		await subscribeDevice(KEY, nav);
		expect(current.unsubscribe).not.toHaveBeenCalled();
	});

	it("fails clearly without the service worker", async () => {
		const nav = { serviceWorker: { getRegistration: vi.fn().mockResolvedValue(undefined) } };
		await expect(subscribeDevice(KEY, nav)).rejects.toThrow(/service worker/);
	});
});
