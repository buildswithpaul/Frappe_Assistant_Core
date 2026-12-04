// Leaving a screen from the open drawer (a chat, a rail icon, Settings). The new screen's
// work, such as loading a chat and rendering its messages, holds the main thread for a
// moment. Navigating first left the drawer open and unresponsive for that moment, then slid
// it away under the screen cross-fade's still snapshot, which read as a freeze. So the
// drawer closes first and the compositor gets a frame to start its slide, which then runs
// while the new screen renders. That navigation skips the cross-fade: the slide is its move.

const fromDrawer = new WeakSet();

/** Whether this navigation closed the drawer on its way out. */
export function navigatedFromDrawer(to) {
	return fromDrawer.has(to);
}

function afterFrames(win, count) {
	return new Promise((resolve) => {
		const step = (left) => (left === 0 ? resolve() : win.requestAnimationFrame(() => step(left - 1)));
		step(count);
	});
}

/**
 * @param {import('vue-router').Router} router
 * @param {() => { drawerOpen: boolean, closeDrawer: () => void }} getLayout the layout store,
 *   read when a navigation runs (Pinia is installed after the router)
 * @param {{ win?: Window }} [env] injectable for tests
 */
export function installDrawerNavigation(router, getLayout, { win = window } = {}) {
	router.beforeEach(async (to, from) => {
		if (from.matched.length === 0) return;
		const layout = getLayout();
		if (!layout.drawerOpen) return;
		fromDrawer.add(to);
		layout.closeDrawer();
		// Two frames: one to apply the closed class, one for the slide to start.
		await afterFrames(win, 2);
	});
}
