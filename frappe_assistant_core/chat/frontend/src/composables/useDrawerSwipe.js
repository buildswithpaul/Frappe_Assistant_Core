import { computed, onBeforeUnmount, onMounted, ref } from "vue";

/**
 * The strip along the left edge where the phone's own back gesture lives: Safari, iOS
 * Home Screen apps and Android gesture navigation all go back a screen from there, and a
 * page cannot stop them. A swipe that opens the drawer starts anywhere but here.
 */
export const SYSTEM_EDGE_PX = 24;
/** A finger held this long before it moves is selecting text, not swiping. */
export const HOLD_MS = 300;
/** Movement before the gesture commits to horizontal (drawer) or vertical (scroll). */
export const AXIS_LOCK_PX = 10;
/** How far across the drawer must be dragged to change state on release. */
export const SNAP_RATIO = 0.35;
/** A flick this fast (px per ms) decides on its own, however short. */
export const FLICK_SPEED = 0.4;

/**
 * Whether a touch at `x` on `target` may start a drawer drag. An open drawer closes from
 * anywhere. A closed one opens from anywhere but the system's back-gesture strip, unless the
 * swipe is the target's own.
 */
export function canStartDrag({ x, open, target }) {
	if (open) return true;
	return x > SYSTEM_EDGE_PX && !swipeBelongsToTarget(target);
}

const EDITABLE = "input, textarea, select, [contenteditable=''], [contenteditable='true']";

/** Whether a touch on `target` is its own: typing in a field, or scrolling something sideways (a table, a code block). */
export function swipeBelongsToTarget(target, win = globalThis.window) {
	for (let el = target; el && el.nodeType === 1; el = el.parentElement) {
		if (el.matches(EDITABLE)) return true;
		if (el.scrollWidth > el.clientWidth) {
			const overflow = win.getComputedStyle(el).overflowX;
			if (overflow === "auto" || overflow === "scroll") return true;
		}
	}
	return false;
}

/** How much of the drawer shows, in px, after the finger moved `dx` from where it started. */
export function revealedWidth({ dx, open, width }) {
	const start = open ? width : 0;
	return Math.min(width, Math.max(0, start + dx));
}

/** Whether the drawer ends open when the finger lifts. */
export function settleOpen({ revealed, width, velocity, wasOpen }) {
	if (velocity > FLICK_SPEED) return true;
	if (velocity < -FLICK_SPEED) return false;
	const threshold = wasOpen ? width * (1 - SNAP_RATIO) : width * SNAP_RATIO;
	return revealed > threshold;
}

/**
 * Drag the off-canvas drawer open with a swipe to the right and closed with a swipe to the
 * left, following the finger the way a native side menu does. The hamburger still works
 * everywhere; this only adds the gesture.
 *
 * @param {object} opts
 * @param {import('vue').Ref<HTMLElement|null>} opts.drawerRef the drawer element (for its width)
 * @param {import('vue').Ref<boolean>} opts.isOpen drawer state
 * @param {import('vue').Ref<boolean>} opts.enabled false at widths where the drawer is not off-canvas
 * @param {(open: boolean) => void} opts.onSettle called on release with the final state
 * @param {Document} [opts.doc] injectable for tests
 */
export function useDrawerSwipe({ drawerRef, isOpen, enabled, onSettle, doc = document }) {
	const dragging = ref(false);
	const revealed = ref(0);
	let gesture = null;

	function drawerWidth() {
		return drawerRef.value?.offsetWidth || 0;
	}

	function onTouchStart(e) {
		if (!enabled.value || e.touches.length !== 1) return;
		const { clientX, clientY } = e.touches[0];
		if (!canStartDrag({ x: clientX, open: isOpen.value, target: e.target })) return;
		gesture = {
			x0: clientX,
			y0: clientY,
			t0: e.timeStamp,
			wasOpen: isOpen.value,
			axis: null,
			lastX: clientX,
			lastT: e.timeStamp,
			velocity: 0,
		};
	}

	function onTouchMove(e) {
		if (!gesture) return;
		const { clientX, clientY } = e.touches[0];
		const dx = clientX - gesture.x0;
		const dy = clientY - gesture.y0;

		if (!gesture.axis) {
			if (Math.hypot(dx, dy) < AXIS_LOCK_PX) return;
			gesture.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
			// A vertical move is the list or page scrolling. On a closed drawer, a move to the
			// left, or one after a long press (selecting text), is not an opening swipe either.
			const notOpening = !gesture.wasOpen && (dx < 0 || e.timeStamp - gesture.t0 > HOLD_MS);
			if (gesture.axis === "y" || notOpening) {
				gesture = null;
				return;
			}
			dragging.value = true;
		}

		// Stop the page from scrolling or panning under the drawer.
		if (e.cancelable) e.preventDefault();
		const dt = e.timeStamp - gesture.lastT;
		if (dt > 0) gesture.velocity = (clientX - gesture.lastX) / dt;
		gesture.lastX = clientX;
		gesture.lastT = e.timeStamp;
		revealed.value = revealedWidth({ dx, open: gesture.wasOpen, width: drawerWidth() });
	}

	function onTouchEnd() {
		if (!gesture) return;
		const { wasOpen, velocity } = gesture;
		const wasDragging = dragging.value;
		gesture = null;
		dragging.value = false;
		if (!wasDragging) return;
		onSettle(settleOpen({ revealed: revealed.value, width: drawerWidth(), velocity, wasOpen }));
	}

	onMounted(() => {
		doc.addEventListener("touchstart", onTouchStart, { passive: true });
		doc.addEventListener("touchmove", onTouchMove, { passive: false });
		doc.addEventListener("touchend", onTouchEnd);
		doc.addEventListener("touchcancel", onTouchEnd);
	});
	onBeforeUnmount(() => {
		doc.removeEventListener("touchstart", onTouchStart);
		doc.removeEventListener("touchmove", onTouchMove);
		doc.removeEventListener("touchend", onTouchEnd);
		doc.removeEventListener("touchcancel", onTouchEnd);
	});

	/** Inline style for the drawer while a finger holds it; none otherwise, so the CSS transition runs. */
	const drawerStyle = computed(() =>
		dragging.value ? { transform: `translateX(${revealed.value - drawerWidth()}px)`, transition: "none" } : undefined
	);
	/** Scrim fades in step with the drag. */
	const scrimStyle = computed(() =>
		dragging.value ? { opacity: drawerWidth() ? revealed.value / drawerWidth() : 0, transition: "none" } : undefined
	);

	return { dragging, drawerStyle, scrimStyle };
}
