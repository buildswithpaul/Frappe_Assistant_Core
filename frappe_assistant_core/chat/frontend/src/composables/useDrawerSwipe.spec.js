import { describe, it, expect, vi, afterEach } from "vitest";
import { defineComponent, h, ref, nextTick } from "vue";
import { mount } from "@vue/test-utils";
import { canStartDrag, revealedWidth, settleOpen, useDrawerSwipe, SYSTEM_EDGE_PX } from "./useDrawerSwipe";

const WIDTH = 300;

describe("drawer swipe rules", () => {
	// Redmine #35468: iOS gives Home Screen apps the edge swipe back, so opening from the edge
	// went back a screen instead.
	it("opens from anywhere but the strip the phone keeps for its back gesture", () => {
		expect(canStartDrag({ x: SYSTEM_EDGE_PX, open: false, target: document.body })).toBe(false);
		expect(canStartDrag({ x: SYSTEM_EDGE_PX + 1, open: false, target: document.body })).toBe(true);
		expect(canStartDrag({ x: 200, open: false, target: document.body })).toBe(true);
	});

	it("leaves typing and sideways scrolling to the thing touched", () => {
		const input = document.createElement("textarea");
		expect(canStartDrag({ x: 200, open: false, target: input })).toBe(false);
		expect(canStartDrag({ x: 200, open: false, target: sidewaysScroller().firstChild })).toBe(false);
	});

	it("closes from anywhere once open", () => {
		expect(canStartDrag({ x: 200, open: true, target: document.createElement("textarea") })).toBe(true);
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

/** A box wider than it shows, as a wide table or code block in a reply is. */
function sidewaysScroller() {
	const box = document.createElement("div");
	box.style.overflowX = "auto";
	Object.defineProperty(box, "scrollWidth", { value: 900 });
	Object.defineProperty(box, "clientWidth", { value: 350 });
	box.appendChild(document.createElement("span"));
	return box;
}

function touchEvent(type, x, y, timeStamp) {
	const event = new Event(type, { bubbles: true, cancelable: true });
	Object.defineProperty(event, "touches", { value: type === "touchend" ? [] : [{ clientX: x, clientY: y }] });
	Object.defineProperty(event, "timeStamp", { value: timeStamp });
	return event;
}

function mountSwipe({ open = false, enabled = true } = {}) {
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
			});
			return () => h("div");
		},
	});
	const wrapper = mount(Host, { attachTo: document.body });
	return { wrapper, onSettle, api: () => api };
}

function drag(points, { target = document, firstMoveAt = 50 } = {}) {
	const [first, ...rest] = points;
	target.dispatchEvent(touchEvent("touchstart", first[0], first[1], 0));
	return rest.map(([x, y], i) => {
		const e = touchEvent("touchmove", x, y, firstMoveAt + i * 50);
		target.dispatchEvent(e);
		return e;
	});
}

describe("useDrawerSwipe", () => {
	let mounted;
	afterEach(() => mounted?.wrapper.unmount());

	it("opens the drawer on a swipe to the right past the threshold", async () => {
		mounted = mountSwipe();
		drag([[60, 300], [120, 302], [220, 305]]);
		await nextTick();
		expect(mounted.api().drawerStyle.value.transform).toBe(`translateX(${160 - WIDTH}px)`);

		document.dispatchEvent(touchEvent("touchend", 0, 0, 200));
		expect(mounted.onSettle).toHaveBeenCalledWith(true);
		expect(mounted.api().drawerStyle.value).toBeUndefined();
	});

	it("keeps the page from scrolling while the drawer follows the finger", () => {
		mounted = mountSwipe();
		const moves = drag([[60, 300], [120, 302]]);
		expect(moves[0].defaultPrevented).toBe(true);
	});

	it("hands a vertical scroll back to the page", () => {
		mounted = mountSwipe();
		const moves = drag([[60, 300], [63, 360], [90, 420]]);
		document.dispatchEvent(touchEvent("touchend", 0, 0, 200));
		expect(moves.some((e) => e.defaultPrevented)).toBe(false);
		expect(mounted.onSettle).not.toHaveBeenCalled();
	});

	it("leaves a swipe from the edge strip to the phone's back gesture", () => {
		mounted = mountSwipe();
		const moves = drag([[5, 300], [60, 300], [200, 300]]);
		document.dispatchEvent(touchEvent("touchend", 0, 0, 200));
		expect(moves.some((e) => e.defaultPrevented)).toBe(false);
		expect(mounted.onSettle).not.toHaveBeenCalled();
	});

	it("ignores a swipe to the left while closed", () => {
		mounted = mountSwipe();
		const moves = drag([[250, 300], [200, 300], [60, 300]]);
		document.dispatchEvent(touchEvent("touchend", 0, 0, 200));
		expect(moves.some((e) => e.defaultPrevented)).toBe(false);
		expect(mounted.onSettle).not.toHaveBeenCalled();
	});

	it("leaves a drag after a long press to selecting text", () => {
		mounted = mountSwipe();
		const moves = drag([[100, 300], [160, 300], [260, 300]], { firstMoveAt: 500 });
		document.dispatchEvent(touchEvent("touchend", 0, 0, 700));
		expect(moves.some((e) => e.defaultPrevented)).toBe(false);
		expect(mounted.onSettle).not.toHaveBeenCalled();
	});

	it("leaves a swipe across a wide table to the table", () => {
		mounted = mountSwipe();
		const table = sidewaysScroller();
		document.body.appendChild(table);
		const moves = drag([[100, 300], [160, 300], [260, 300]], { target: table.firstChild });
		table.firstChild.dispatchEvent(touchEvent("touchend", 0, 0, 200));
		table.remove();
		expect(moves.some((e) => e.defaultPrevented)).toBe(false);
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
		drag([[60, 300], [200, 300]]);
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
