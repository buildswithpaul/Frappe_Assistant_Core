import { nextTick } from "vue";

const TOUCH_QUERY = "(pointer: coarse)";
const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

/**
 * Cross-fades between screens on touch devices, the way an installed app moves
 * from one screen to the next instead of swapping the page in one frame.
 *
 * The browser snapshots the old screen, the router renders the new one, and
 * the browser fades between them. Desktop, reduced-motion users and browsers
 * without the View Transitions API keep the instant swap.
 *
 * @param {import('vue-router').Router} router
 * @param {{ doc?: Document, win?: Window, skip?: (to) => boolean }} [env] `skip` leaves a
 *   navigation to its own motion (one from the drawer slides the drawer away); doc and win are
 *   injectable for tests
 */
export function installViewTransitions(router, { doc = document, win = window, skip = () => false } = {}) {
	if (typeof doc.startViewTransition !== "function") return;

	let finishRender = null;

	router.beforeResolve((to, from) => {
		const isFirstNavigation = from.matched.length === 0;
		if (isFirstNavigation || to.path === from.path || skip(to) || !wantsTransition(win)) return;

		return new Promise((resolve) => {
			doc.startViewTransition(
				() =>
					new Promise((done) => {
						finishRender = done;
						// The old screen is captured; let the navigation commit.
						resolve();
					})
			);
		});
	});

	router.afterEach(async () => {
		if (!finishRender) return;
		const done = finishRender;
		finishRender = null;
		// The route changed; the new screen is in the DOM after Vue's next flush.
		await nextTick();
		done();
	});
}

function wantsTransition(win) {
	const matches = (query) => Boolean(win.matchMedia?.(query).matches);
	return matches(TOUCH_QUERY) && !matches(REDUCED_MOTION_QUERY);
}
