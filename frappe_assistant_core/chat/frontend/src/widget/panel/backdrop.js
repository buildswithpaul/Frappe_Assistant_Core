/**
 * The dimmed part of Desk beside the phone panel (above it, or left of it in landscape):
 * a tap on it closes the panel.
 *
 * It lives in Desk's document, outside the panel's shadow root, so its look is inline: no
 * stylesheet of ours reaches Desk. It sits one layer under the panel host (panel.css, 1050).
 */
const STYLE = {
	position: "fixed",
	inset: "0",
	zIndex: "1049",
	background: "rgba(26, 26, 23, 0.32)",
	webkitTapHighlightColor: "transparent",
};

export function createBackdrop(onTap) {
	const el = document.createElement("div");
	el.id = "fac-widget-backdrop";
	el.hidden = true;
	el.setAttribute("aria-hidden", "true");
	Object.assign(el.style, STYLE);
	el.addEventListener("click", onTap);
	document.body.appendChild(el);
	return {
		el,
		show(on) {
			el.hidden = !on;
		},
		remove() {
			el.removeEventListener("click", onTap);
			el.remove();
		},
	};
}
