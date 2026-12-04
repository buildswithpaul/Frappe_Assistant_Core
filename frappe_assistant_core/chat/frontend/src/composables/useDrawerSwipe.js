import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { isStandalone } from "@/composables/usePwaInstall";

/** A swipe that opens the drawer must start this close to the left edge. */
export const EDGE_PX = 24;
/** Movement before the gesture commits to horizontal (drawer) or vertical (scroll). */
export const AXIS_LOCK_PX = 10;
/** How far across the drawer must be dragged to change state on release. */
export const SNAP_RATIO = 0.35;
/** A flick this fast (px per ms) decides on its own, however short. */
export const FLICK_SPEED = 0.4;

/**
 * Whether a touch at `x` may start a drawer drag. A closed drawer only opens
 * from the edge, and only in the installed app: in a browser tab the edge
 * swipe is the browser's own back gesture.
 */
export function canStartDrag({ x, open, standalone }) {
	if (open) return true;
	return standalone && x <= EDGE_PX;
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
 * Drag the off-canvas drawer open from the left edge and closed with a swipe,
 * following the finger the way a native side menu does. The hamburger still
 * works everywhere; this only adds the gesture.
 *
 * @param {object} opts
 * @param {import('vue').Ref<HTMLElement|null>} opts.drawerRef the drawer element (for its width)
 * @param {import('vue').Ref<boolean>} opts.isOpen drawer state
 * @param {import('vue').Ref<boolean>} opts.enabled false at widths where the drawer is not off-canvas
 * @param {(open: boolean) => void} opts.onSettle called on release with the final state
 * @param {Document} [opts.doc] injectable for tests
 * @param {() => boolean} [opts.standalone] injectable for tests
 */
export function useDrawerSwipe({ drawerRef, isOpen, enabled, onSettle, doc = document, standalone = isStandalone }) {
	const dragging = ref(false);
	const revealed = ref(0);
	let gesture = null;

	function drawerWidth() {
		return drawerRef.value?.offsetWidth || 0;
	}

	function onTouchStart(e) {
		if (!enabled.value || e.touches.length !== 1) return;
		const { clientX, clientY } = e.touches[0];
		if (!canStartDrag({ x: clientX, open: isOpen.value, standalone: standalone() })) return;
		gesture = { x0: clientX, y0: clientY, wasOpen: isOpen.value, axis: null, lastX: clientX, lastT: e.timeStamp, velocity: 0 };
	}

	function onTouchMove(e) {
		if (!gesture) return;
		const { clientX, clientY } = e.touches[0];
		const dx = clientX - gesture.x0;
		const dy = clientY - gesture.y0;

		if (!gesture.axis) {
			if (Math.hypot(dx, dy) < AXIS_LOCK_PX) return;
			gesture.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
			if (gesture.axis === "y") {
				// A vertical move is the list or page scrolling: hand it back.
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
