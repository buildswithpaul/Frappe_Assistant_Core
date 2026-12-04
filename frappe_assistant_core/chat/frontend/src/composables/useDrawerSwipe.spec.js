import { describe, it, expect, vi, afterEach } from "vitest";
import { defineComponent, h, ref, nextTick } from "vue";
import { mount } from "@vue/test-utils";
import { canStartDrag, revealedWidth, settleOpen, useDrawerSwipe, EDGE_PX } from "./useDrawerSwipe";

const WIDTH = 300;

describe("drawer swipe rules", () => {
	it("opens only from the left edge, and only in the installed app", () => {
		expect(canStartDrag({ x: EDGE_PX, open: false, standalone: true })).toBe(true);
		expect(canStartDrag({ x: EDGE_PX + 1, open: false, standalone: true })).toBe(false);
		// In a browser tab the edge swipe is the browser's back gesture.
		expect(canStartDrag({ x: 5, open: false, standalone: false })).toBe(false);
	});

	it("closes from anywhere once open, in the app or a tab", () => {
		expect(canStartDrag({ x: 200, open: true, standalone: false })).toBe(true);
	});

	it("follows the finger and stays within the drawer", () => {
		expect(revealedWidth({ dx: 120, open: false, width: WIDTH })).toBe(120);
		expect(revealedWidth({ dx: 900, open: false, width: WIDTH })).toBe(WIDTH);
		expect(revealedWidth({ dx: -80, open: true, width: WIDTH })).toBe(220);
		expect(revealedWidth({ dx: -900, open: true, width: WIDTH })).toBe(0);
	});

	it("settles by distance when the finger lifts slowly", () => {
		expect(settleOpen({ revealed: 120, width: WIDTH, velocity: 0, wasOpen: false })).toBe(true);
		expect(settleOpen({ revealed: 90, width: WIDTH, velocity: 0, wasOpen: false })).toBe(false);
		expect(settleOpen({ revealed: 220, width: WIDTH, velocity: 0, wasOpen: true })).toBe(true);
		expect(settleOpen({ revealed: 180, width: WIDTH, velocity: 0, wasOpen: true })).toBe(false);
	});

	it("lets a quick flick decide, however short", () => {
		expect(settleOpen({ revealed: 30, width: WIDTH, velocity: 1, wasOpen: false })).toBe(true);
		expect(settleOpen({ revealed: 280, width: WIDTH, velocity: -1, wasOpen: true })).toBe(false);
	});
});

function touchEvent(type, x, y, timeStamp) {
	const event = new Event(type, { bubbles: true, cancelable: true });
	Object.defineProperty(event, "touches", { value: type === "touchend" ? [] : [{ clientX: x, clientY: y }] });
	Object.defineProperty(event, "timeStamp", { value: timeStamp });
	return event;
}

function mountSwipe({ open = false, standalone = true, enabled = true } = {}) {
	const onSettle = vi.fn();
	const isOpen = ref(open);
	let api;
	const Host = defineComponent({
		setup() {
			// jsdom lays nothing out, so the drawer reports the width a phone gives it.
			const drawerRef = ref({ offsetWidth: WIDTH });
			api = useDrawerSwipe({
				drawerRef,
				isOpen,
				enabled: ref(enabled),
				onSettle,
				standalone: () => standalone,
			});
			return () => h("div");
		},
	});
	const wrapper = mount(Host, { attachTo: document.body });
	return { wrapper, onSettle, api: () => api };
}

function drag(points) {
	const [first, ...rest] = points;
	document.dispatchEvent(touchEvent("touchstart", first[0], first[1], 0));
	const moves = rest.map(([x, y], i) => {
		const e = touchEvent("touchmove", x, y, (i + 1) * 50);
		document.dispatchEvent(e);
		return e;
	});
	return moves;
}

describe("useDrawerSwipe", () => {
	let mounted;
	afterEach(() => mounted?.wrapper.unmount());

	it("opens the drawer when dragged from the edge past the threshold", async () => {
		mounted = mountSwipe();
		drag([[5, 300], [60, 302], [160, 305]]);
		await nextTick();
		expect(mounted.api().drawerStyle.value.transform).toBe(`translateX(${155 - WIDTH}px)`);

		document.dispatchEvent(touchEvent("touchend", 0, 0, 200));
		expect(mounted.onSettle).toHaveBeenCalledWith(true);
		expect(mounted.api().drawerStyle.value).toBeUndefined();
	});

	it("keeps the page from scrolling while the drawer follows the finger", () => {
		mounted = mountSwipe();
		const moves = drag([[5, 300], [60, 302]]);
		expect(moves[0].defaultPrevented).toBe(true);
	});

	it("hands a vertical scroll back to the page", () => {
		mounted = mountSwipe();
		const moves = drag([[5, 300], [8, 360], [40, 420]]);
		document.dispatchEvent(touchEvent("touchend", 0, 0, 200));
		expect(moves.some((e) => e.defaultPrevented)).toBe(false);
		expect(mounted.onSettle).not.toHaveBeenCalled();
	});

	it("ignores a touch away from the edge while closed", () => {
		mounted = mountSwipe();
		drag([[150, 300], [260, 300]]);
		document.dispatchEvent(touchEvent("touchend", 0, 0, 200));
		expect(mounted.onSettle).not.toHaveBeenCalled();
	});

	it("closes the open drawer on a swipe to the left", () => {
		mounted = mountSwipe({ open: true });
		drag([[250, 300], [200, 300], [60, 300]]);
		document.dispatchEvent(touchEvent("touchend", 0, 0, 200));
		expect(mounted.onSettle).toHaveBeenCalledWith(false);
	});

	it("does nothing where the drawer is not off-canvas", () => {
		mounted = mountSwipe({ enabled: false });
		drag([[5, 300], [200, 300]]);
		document.dispatchEvent(touchEvent("touchend", 0, 0, 200));
		expect(mounted.onSettle).not.toHaveBeenCalled();
	});

	it("does not treat a plain tap as a swipe", () => {
		mounted = mountSwipe({ open: true });
		drag([[250, 300], [252, 301]]);
		document.dispatchEvent(touchEvent("touchend", 0, 0, 200));
		expect(mounted.onSettle).not.toHaveBeenCalled();
	});
});
