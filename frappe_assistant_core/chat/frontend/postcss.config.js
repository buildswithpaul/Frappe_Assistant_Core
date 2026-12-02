import tailwindcss from "tailwindcss";
import autoprefixer from "autoprefixer";
import { postcssScope } from "./build/postcssScope.js";
import { FUI_SCOPE } from "./src/constants/frappeUiScope.js";

const fuiScope = { scope: `.${FUI_SCOPE}`, themeExcept: ".high-contrast" };

export default {
	plugins: [
		tailwindcss(),
		postcssScope({ ...fuiScope, file: "src/styles/frappe-ui-base.css", weightless: true }),
		postcssScope({ ...fuiScope, file: "src/styles/frappe-ui.css" }),
		autoprefixer(),
	],
};
