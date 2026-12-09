const WIDTH = 400;
const HEIGHT = 650;
const SPACING = 16;
const TIGHT = 10;
const MARGIN = 20;
export const COMPACT_BREAKPOINT = 1024;
export const PHONE_BREAKPOINT = 480;
// dvh is the visible height, so the composer clears Safari's toolbar; the strip above stays Desk.
const PHONE_SHEET_HEIGHT = "85dvh";
const SIDE_PANEL_WIDTH = "min(420px, 100%)";

const isPhoneWidth = (width) => width <= PHONE_BREAKPOINT;
// A phone held sideways is short and wide; a tablet held sideways is not short.
export const isPhoneLandscape = (width, height) =>
	height <= PHONE_BREAKPOINT && width > height && width < COMPACT_BREAKPOINT;
// Either way the panel takes the phone's full height or most of it and dims the rest of Desk.
export const isPhoneLayout = (width, height) => isPhoneWidth(width) || isPhoneLandscape(width, height);

/**
 * Where the panel sits relative to the launcher button. Same rules as the old
 * widget's position_chat_window: above the button when it fits, else below,
 * else pinned to the top; aligned to the button's edge, else centred. Under
 * 1024px (phone/tablet Desk) it is a bottom sheet above the launcher instead, and
 * at phone width a sheet from the bottom edge, with the top of Desk still in view. On a
 * phone held sideways a bottom sheet would be a sliver, so it is a full-height panel on
 * the right, with the left of Desk still in view.
 */
export function computePlacement({ btnRect, width, height }) {
	if (isPhoneLandscape(width, height)) {
		return {
			left: "auto",
			right: "0px",
			top: "0px",
			bottom: "0px",
			width: SIDE_PANEL_WIDTH,
			height: "100dvh",
			maxHeight: "100dvh",
		};
	}
	if (isPhoneWidth(width)) {
		return {
			left: "0px",
			right: "0px",
			top: "auto",
			bottom: "0px",
			width: "auto",
			height: PHONE_SHEET_HEIGHT,
			maxHeight: PHONE_SHEET_HEIGHT,
		};
	}
	if (width < COMPACT_BREAKPOINT) {
		return {
			left: "8px",
			right: "8px",
			top: "auto",
			bottom: "76px",
			width: "auto",
			height: "min(72dvh, calc(100svh - 92px))",
			maxHeight: "min(72dvh, calc(100svh - 92px))",
		};
	}
	if (!btnRect || btnRect.width === 0 || btnRect.height === 0) {
		return {
			left: `${Math.max(MARGIN, (width - WIDTH) / 2)}px`,
			right: "auto",
			top: `${Math.max(MARGIN, (height - HEIGHT) / 2)}px`,
			bottom: "auto",
		};
	}

	const css = {};
	if (btnRect.top >= HEIGHT + SPACING) {
		css.bottom = `${height - btnRect.top + TIGHT}px`;
		css.top = "auto";
	} else if (height - btnRect.bottom >= HEIGHT + SPACING) {
		css.top = `${btnRect.bottom + SPACING}px`;
		css.bottom = "auto";
	} else {
		// Not enough room either way: stay clear of the button; max-height trims the panel.
		css.bottom = `${height - btnRect.top + TIGHT}px`;
		css.top = "auto";
	}

	if (width - btnRect.right >= WIDTH) {
		css.left = `${btnRect.left}px`;
		css.right = "auto";
	} else if (btnRect.left >= WIDTH) {
		css.right = `${width - btnRect.right}px`;
		css.left = "auto";
	} else {
		css.left = `${Math.max(MARGIN, (width - WIDTH) / 2)}px`;
		css.right = "auto";
	}
	return css;
}

const RESET = { left: "", right: "", top: "", bottom: "", width: "", height: "", maxHeight: "" };

/** Position the panel host next to the launcher (the launcher keeps its own saved drag position). */
const hasSize = (r) => !!r && r.width > 0 && r.height > 0;

/**
 * `anchorRect` is the launcher button's rect captured before the open state hid it: a hidden
 * button measures 0x0, which would centre the panel instead of anchoring it. Returns the rect used.
 */
export function placePanel(host, anchorRect = null) {
	const launcher = document.getElementById("fac-widget-launcher");
	const widget = launcher && launcher.shadowRoot && launcher.shadowRoot.querySelector(".faco-toggle-btn");
	const measured = widget ? widget.getBoundingClientRect() : null;
	const btnRect = hasSize(measured) ? measured : anchorRect;
	const css = computePlacement({ btnRect, width: window.innerWidth, height: window.innerHeight });
	Object.assign(host.style, RESET, css);
	return hasSize(btnRect) ? btnRect : null;
}
