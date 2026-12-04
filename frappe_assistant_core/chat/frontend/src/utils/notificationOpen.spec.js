import { describe, it, expect, vi } from "vitest";
import { listenForNotificationOpens, NOTIFICATION_OPEN_MESSAGE, routeForNotification } from "./notificationOpen";

const ORIGIN = "https://erp.test";

describe("routeForNotification", () => {
	it("turns the app URL into its in-app route", () => {
		expect(routeForNotification("https://erp.test/copilot/chat/abc", ORIGIN)).toBe("/chat/abc");
	});

	it("ignores anything outside the app or the site", () => {
		expect(routeForNotification("https://evil.test/copilot/chat/abc", ORIGIN)).toBeNull();
		expect(routeForNotification("https://erp.test/app/user", ORIGIN)).toBeNull();
		expect(routeForNotification("::not a url", ORIGIN)).toBeNull();
	});
});

describe("listenForNotificationOpens", () => {
	function setUp() {
		const listeners = [];
		const container = { addEventListener: (type, fn) => listeners.push(fn) };
		const router = { push: vi.fn() };
		listenForNotificationOpens(router, { container, origin: ORIGIN });
		const send = (data) => listeners.forEach((fn) => fn({ data }));
		return { router, send };
	}

	it("moves the open app to the conversation the notification names", () => {
		const { router, send } = setUp();
		send({ type: NOTIFICATION_OPEN_MESSAGE, url: "https://erp.test/copilot/chat/abc" });
		expect(router.push).toHaveBeenCalledWith("/chat/abc");
	});

	it("ignores other messages from the worker", () => {
		const { router, send } = setUp();
		send({ type: "something-else", url: "https://erp.test/copilot/chat/abc" });
		expect(router.push).not.toHaveBeenCalled();
	});
});
