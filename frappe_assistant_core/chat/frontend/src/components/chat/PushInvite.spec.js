import { mount, flushPromises } from "@vue/test-utils";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("@/api/client", () => ({
	api: {
		push: {
			status: vi.fn(),
			key: vi.fn().mockResolvedValue({ public_key: "AQID" }),
			subscribe: vi.fn().mockResolvedValue({ devices: 1 }),
			unsubscribe: vi.fn(),
			presence: vi.fn(),
		},
	},
}));
vi.mock("@/utils/pushDevice", () => ({
	pushSupport: vi.fn(() => "supported"),
	currentSubscription: vi.fn().mockResolvedValue(null),
	subscribeDevice: vi.fn(),
	deviceLabel: vi.fn(() => "Android · Chrome"),
}));

import { api } from "@/api/client";
import { pushSupport, subscribeDevice } from "@/utils/pushDevice";
import { _resetPushStateForTests } from "@/composables/usePushNotifications";
import PushInvite from "./PushInvite.vue";

const device = { endpoint: "https://fcm.googleapis.com/x", toJSON: () => ({ endpoint: "https://fcm.googleapis.com/x" }) };

function setPermission(now, answer = now) {
	globalThis.Notification = { permission: now, requestPermission: vi.fn().mockResolvedValue(answer) };
}

// Production: the installed app and /copilot tabs run under FAC Chat's service worker.
function controlledBy(worker) {
	Object.defineProperty(globalThis.navigator, "serviceWorker", {
		configurable: true,
		value: { controller: worker },
	});
}

async function mountInvite() {
	const wrapper = mount(PushInvite);
	await flushPromises();
	return wrapper;
}

beforeEach(() => {
	_resetPushStateForTests();
	localStorage.clear();
	vi.clearAllMocks();
	pushSupport.mockReturnValue("supported");
	subscribeDevice.mockResolvedValue(device);
	setPermission("default", "granted");
	controlledBy({});
});

afterEach(() => {
	delete globalThis.Notification;
	delete globalThis.navigator.serviceWorker;
});

describe("PushInvite", () => {
	it("offers notifications on a device that has none", async () => {
		const w = await mountInvite();
		expect(w.find("[data-test=push-invite]").exists()).toBe(true);
		expect(w.text()).toContain("Get notified when FACO needs you");
	});

	it("turns them on from the offer, and says so", async () => {
		const w = await mountInvite();
		await w.find("[data-test=push-invite-on]").trigger("click");
		await flushPromises();
		expect(api.push.subscribe).toHaveBeenCalledWith(device.toJSON(), "Android · Chrome");
		expect(w.find("[data-test=push-invite-done]").exists()).toBe(true);
	});

	it("is not offered again after Not now", async () => {
		const w = await mountInvite();
		await w.find("[data-test=push-invite-later]").trigger("click");
		expect(w.find("[data-test=push-invite]").exists()).toBe(false);

		const again = await mountInvite();
		expect(again.find("[data-test=push-invite]").exists()).toBe(false);
	});

	it("explains a refusal and is not offered again", async () => {
		setPermission("default", "denied");
		const w = await mountInvite();
		await w.find("[data-test=push-invite-on]").trigger("click");
		await flushPromises();
		expect(w.find("[data-test=push-invite-blocked]").exists()).toBe(true);

		const again = await mountInvite();
		expect(again.find("[data-test=push-invite]").exists()).toBe(false);
	});

	it("keeps the offer, with a retry note, when subscribing fails", async () => {
		subscribeDevice.mockRejectedValue(new Error("AbortError"));
		const w = await mountInvite();
		await w.find("[data-test=push-invite-on]").trigger("click");
		await flushPromises();
		expect(w.find("[data-test=push-invite-failed]").exists()).toBe(true);
		expect(w.find("[data-test=push-invite-on]").exists()).toBe(true);
	});

	it("stays away where FAC Chat's service worker does not run, such as Desk's widget", async () => {
		controlledBy(null);
		const w = await mountInvite();
		expect(w.find("[data-test=push-invite]").exists()).toBe(false);
	});
});
