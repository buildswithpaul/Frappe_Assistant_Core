import tailwindcss from "tailwindcss";
import autoprefixer from "autoprefixer";
import { postcssScope } from "./build/postcssScope.js";
import { FUI_SCOPE } from "./src/constants/frappeUiScope.js";

export default {
	plugins: [
		tailwindcss(),
		postcssScope({ file: "src/styles/frappe-ui.css", scope: `.${FUI_SCOPE}`, themeExcept: ".high-contrast" }),
		autoprefixer(),
	],
};
