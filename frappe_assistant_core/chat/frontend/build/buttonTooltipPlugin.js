import { resolve } from "node:path";

const SHIM = resolve(import.meta.dirname, "buttonTooltipShim.js");
// The Vue plugin splits a component into `?vue&type=script...` requests; the importer carries that query.
const BUTTON = /[\\/]node_modules[\\/]frappe-ui[\\/]src[\\/]components[\\/]Button[\\/]Button\.vue(?:\?.*)?$/;
const REDIRECTED = new Set(["reka-ui", "../Tooltip/TooltipBubble.vue"]);

/** SPA and widget builds: send frappe-ui Button's tooltip imports to the throwing shim; nothing else moves. */
export function buttonTooltipShim() {
	return {
		name: "fac-button-tooltip-shim",
		enforce: "pre",
		resolveId(source, importer) {
			return importer && BUTTON.test(importer) && REDIRECTED.has(source) ? SHIM : null;
		},
	};
}
