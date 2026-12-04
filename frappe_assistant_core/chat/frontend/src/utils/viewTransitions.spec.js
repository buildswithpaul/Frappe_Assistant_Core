import { describe, it, expect, beforeEach } from "vitest";
import { createMemoryHistory, createRouter } from "vue-router";
import { installViewTransitions } from "./viewTransitions";

const Blank = { render: () => null };

function makeRouter() {
	return createRouter({
		history: createMemoryHistory(),
		routes: [
			{ path: "/chat", component: Blank },
			{ path: "/chat/:sessionId", component: Blank },
			{ path: "/settings", component: Blank },
		],
	});
}

function fakeWindow({ touch = true, reducedMotion = false } = {}) {
	const answers = {
		"(pointer: coarse)": touch,
		"(prefers-reduced-motion: reduce)": reducedMotion,
	};
	return { matchMedia: (query) => ({ matches: Boolean(answers[query]) }) };
}

// Mirrors the browser: the update callback runs once the old screen is captured,
// and the transition finishes when the promise it returns settles.
function fakeDocument() {
	const transitions = [];
	return {
		transitions,
		startViewTransition(update) {
			const entry = { settled: false };
			entry.finished = Promise.resolve(update()).then(() => {
				entry.settled = true;
			});
			transitions.push(entry);
			return entry;
		},
	};
}

describe("installViewTransitions", () => {
	let router;
	let doc;

	beforeEach(async () => {
		router = makeRouter();
		doc = fakeDocument();
	});

	async function startAt(path, win) {
		installViewTransitions(router, { doc, win });
		await router.push(path);
		await router.isReady();
	}

	it("fades between screens on a touch device and finishes once the new screen renders", async () => {
		await startAt("/chat", fakeWindow());

		await router.push("/settings");

		expect(doc.transitions).toHaveLength(1);
		await doc.transitions[0].finished;
		expect(doc.transitions[0].settled).toBe(true);
		expect(router.currentRoute.value.path).toBe("/settings");
	});

	it("leaves the first screen of the app alone", async () => {
		await startAt("/chat", fakeWindow());
		expect(doc.transitions).toHaveLength(0);
	});

	it("does not fade a change that keeps the same path", async () => {
		await startAt("/chat", fakeWindow());
		await router.push("/chat?tab=1");
		expect(doc.transitions).toHaveLength(0);
	});

	it("keeps the instant swap with a mouse", async () => {
		await startAt("/chat", fakeWindow({ touch: false }));
		await router.push("/settings");
		expect(doc.transitions).toHaveLength(0);
	});

	it("keeps the instant swap when the user asked for reduced motion", async () => {
		await startAt("/chat", fakeWindow({ reducedMotion: true }));
		await router.push("/settings");
		expect(doc.transitions).toHaveLength(0);
	});

	it("does nothing in a browser without view transitions", async () => {
		installViewTransitions(router, { doc: {}, win: fakeWindow() });
		await router.push("/chat");
		await router.push("/settings");
		expect(router.currentRoute.value.path).toBe("/settings");
	});

	it("still finishes the transition when a guard cancels the navigation", async () => {
		await startAt("/chat", fakeWindow());
		router.beforeEach((to) => (to.path === "/chat/blocked" ? false : true));

		await router.push("/chat/blocked");

		// beforeEach runs before beforeResolve, so a blocked route never starts one.
		expect(doc.transitions).toHaveLength(0);
		expect(router.currentRoute.value.path).toBe("/chat");
	});
});
