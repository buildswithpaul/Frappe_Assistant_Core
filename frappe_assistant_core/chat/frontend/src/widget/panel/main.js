import { createApp } from "vue";
import { createPinia } from "pinia";
import "vue-echarts/dist/csp/style.css";
import "./preflight.css";
import "@/styles/quiet-ledger.css";
import "@/styles/robot.css";
import "@/styles/fui.js";
import "./panel.css";
import PanelApp from "./PanelApp.vue";
import { createRouterShim } from "./routerShim.js";
import { isPhoneLayout, placePanel } from "./placement.js";
import { createBackdrop } from "./backdrop.js";
import { bridge } from "../bridge.js";
import { isolateTyping } from "./keyIsolation.js";
import { TELEPORT_TARGET_KEY } from "@/composables/useTeleportTarget";
import { configureWidgetSurface } from "./widgetSurface.js";
import { mirrorDeskTheme } from "@/utils/deskTheme";
import { FUI_SCOPE } from "@/constants/frappeUiScope.js";

// frappe-ui's portalTargetKey, through the global registry: importing it would pull in the barrel.
const FUI_PORTAL_TARGET_KEY = Symbol.for("frappe-ui:portal-target");

export async function mountPanel(config) {
	configureWidgetSurface();

	const host = document.createElement("div");
	host.id = "fac-widget-panel";
	host.hidden = true;
	document.body.appendChild(host);
	mirrorDeskTheme(host);
	const root = host.attachShadow({ mode: "open" });
	const releaseTyping = isolateTyping(host);

	// Styles land before first paint: wait for every stylesheet.
	await Promise.all(
		(config.css || []).map(
			(href) =>
				new Promise((done) => {
					const link = document.createElement("link");
					link.rel = "stylesheet";
					link.href = href;
					link.onload = link.onerror = () => done();
					root.appendChild(link);
				})
		)
	);

	const overlay = document.createElement("div");
	overlay.className = "fac-overlay";
	// frappe-ui's overlays (reka-ui portals) default to <body>; this target keeps them in the shadow
	// root, inside the .fac-fui scope their styles need.
	const fuiPortal = document.createElement("div");
	fuiPortal.className = FUI_SCOPE;
	const mountEl = document.createElement("div");
	mountEl.className = "fac-panel-root";
	root.append(mountEl, overlay, fuiPortal);

	const app = createApp(PanelApp);
	app.use(createPinia());
	app.use(createRouterShim());
	app.provide(TELEPORT_TARGET_KEY, overlay);
	app.provide(FUI_PORTAL_TARGET_KEY, fuiPortal);
	app.mount(mountEl);

	// Closing goes through the launcher, which owns the open state and the button.
	const backdrop = createBackdrop(() => bridge.emit("close"));

	// The launcher can be dragged or the window resized while the panel is open.
	// The launcher button is hidden while open, so remember where it last had a size.
	let anchor = null;
	const place = () => {
		anchor = placePanel(host, anchor) || anchor;
		backdrop.show(!host.hidden && isPhoneLayout(window.innerWidth, window.innerHeight));
	};
	window.addEventListener("resize", place);

	return {
		open({ anchorRect } = {}) {
			if (anchorRect && anchorRect.width > 0 && anchorRect.height > 0) anchor = anchorRect;
			host.hidden = false;
			place();
		},
		close() {
			host.hidden = true;
			backdrop.show(false);
		},
		destroy() {
			window.removeEventListener("resize", place);
			releaseTyping();
			app.unmount();
			backdrop.remove();
			host.remove();
		},
	};
}
