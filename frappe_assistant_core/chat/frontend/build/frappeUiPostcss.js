import tailwindcss from "tailwindcss";
import { postcssScope } from "./postcssScope.js";
import { FUI_SCOPE } from "../src/constants/frappeUiScope.js";

const fuiScope = { scope: `.${FUI_SCOPE}`, themeExcept: ".high-contrast" };

/**
 * The PostCSS plugins that compile frappe-ui's stylesheets and confine them to .fac-fui, shared by
 * the SPA (postcss.config.js) and the widget (vite.widget.config.js), which adds its shadow-host
 * retargeting after them.
 */
export function frappeUiPostcssPlugins() {
	return [
		tailwindcss(),
		postcssScope({ ...fuiScope, file: "src/styles/frappe-ui-base.css", weightless: true }),
		postcssScope({ ...fuiScope, file: "src/styles/frappe-ui.css" }),
	];
}
