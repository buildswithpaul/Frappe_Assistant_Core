import { FUI_SCOPE } from "@/constants/frappeUiScope";

// frappe-ui's `portalTargetKey`, a Symbol.for() key so a host can name it without importing it.
// Importing it from "frappe-ui" would pull the whole frappe-ui barrel into the entry bundle.
export const PORTAL_TARGET_KEY = Symbol.for("frappe-ui:portal-target");

/**
 * Give every frappe-ui overlay (Dropdown, Tooltip, Dialog, Popover…) one host inside the
 * fac-fui scope. Overlays teleport out of the component tree, so without this they land on
 * <body>, outside the scope, and render unstyled.
 */
export function installFrappeUiPortal(app) {
	let host = document.body.querySelector(":scope > [data-fac-fui-portal]");
	if (!host) {
		host = document.createElement("div");
		host.className = FUI_SCOPE;
		host.setAttribute("data-fac-fui-portal", "");
		document.body.appendChild(host);
	}
	app.provide(PORTAL_TARGET_KEY, host);
	return host;
}
