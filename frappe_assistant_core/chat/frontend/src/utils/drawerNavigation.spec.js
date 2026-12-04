import { describe, it, expect, beforeEach } from "vitest";
import { createMemoryHistory, createRouter } from "vue-router";
import { installDrawerNavigation, navigatedFromDrawer } from "./drawerNavigation";
import { installViewTransitions } from "./viewTransitions";

// Redmine #35466: tapping a chat in the open drawer held the drawer open while the chat
// loaded, then slid it away under the cross-fade's still snapshot, which read as a freeze.
const Blank = { render: () => null };
// Router guards run a few promise turns after push(); a macrotask lets them all through.
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function makeRouter() {
	return createRouter({
		history: createMemoryHistory(),
		routes: [
			{ path: "/chat", component: Blank },
			{ path: "/chat/:sessionId", component: Blank },
			{ path: "/pages", component: Blank },
		],
	});
}

// Frames run when the test says so, so the order of close and navigate is observable.
function fakeWindow() {
	const queue = [];
	return {
		queue,
		requestAnimationFrame: (cb) => queue.push(cb),
		matchMedia: (query) => ({ matches: query === "(pointer: coarse)" }),
		flushFrame() {
			queue.splice(0).forEach((cb) => cb());
		},
	};
}

describe("navigating from the open drawer", () => {
	let router;
	let layout;
	let win;
	let events;

	beforeEach(async () => {
		router = makeRouter();
		events = [];
		layout = {
			drawerOpen: false,
			closeDrawer() {
				this.drawerOpen = false;
				events.push("drawer closed");
			},
		};
		win = fakeWindow();
		installDrawerNavigation(router, () => layout, { win });
		router.afterEach(() => events.push("navigated"));
		await router.push("/chat");
		await router.isReady();
		events.length = 0;
	});

	it("closes the drawer and lets its slide start before the new screen", async () => {
		layout.drawerOpen = true; // the user opened it, then tapped a chat
		const navigation = router.push("/chat/s1");
		await settle();
		expect(events).toEqual(["drawer closed"]);

		win.flushFrame();
		await settle();
		expect(events).toEqual(["drawer closed"]);
		win.flushFrame();
		await navigation;

		expect(events).toEqual(["drawer closed", "navigated"]);
		expect(navigatedFromDrawer(router.currentRoute.value)).toBe(true);
	});

	it("leaves a navigation with the drawer shut alone", async () => {
		await router.push("/pages");
		expect(events).toEqual(["navigated"]);
		expect(navigatedFromDrawer(router.currentRoute.value)).toBe(false);
		expect(win.queue).toHaveLength(0);
	});

	it("skips the screen cross-fade for it: the drawer's slide is the move", async () => {
		const doc = { transitions: 0, startViewTransition: () => doc.transitions++ };
		installViewTransitions(router, { doc, win, skip: navigatedFromDrawer });
		layout.drawerOpen = true;
		const navigation = router.push("/pages");
		await settle();
		win.flushFrame();
		await settle();
		win.flushFrame();
		await navigation;
		expect(doc.transitions).toBe(0);
		expect(router.currentRoute.value.path).toBe("/pages");
	});
});
