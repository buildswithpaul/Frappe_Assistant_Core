import autoprefixer from "autoprefixer";
import { frappeUiPostcssPlugins } from "./build/frappeUiPostcss.js";

export default {
	plugins: [...frappeUiPostcssPlugins(), autoprefixer()],
};
