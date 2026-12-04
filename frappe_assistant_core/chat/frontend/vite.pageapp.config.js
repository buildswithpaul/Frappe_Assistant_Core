import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import { resolve } from "path";
import { buttonTooltipShim } from "./build/buttonTooltipPlugin.js";
import { frappeUiPostcssPlugins } from "./build/frappeUiPostcss.js";

// A FAC Page installed as an app of its own: /fac-app/page/<name>/ (chat/page_app/renderer.py)
// reads this build's manifest. A normal document, so no shadow-host retargeting.
export default defineConfig({
	base: "/assets/frappe_assistant_core/chat/page-app/",
	plugins: [buttonTooltipShim(), vue()],
	resolve: {
		alias: [
			{
				find: /^@fui\//,
				replacement: resolve(import.meta.dirname, "node_modules/frappe-ui/src/components") + "/",
			},
			{ find: /^@\//, replacement: resolve(import.meta.dirname, "src") + "/" },
			{ find: /^frappe-ui$/, replacement: resolve(import.meta.dirname, "build/frappeUiCallShim.js") },
			{
				find: /^vue-echarts$/,
				replacement: resolve(import.meta.dirname, "node_modules/vue-echarts/dist/csp/index.esm.js"),
			},
		],
	},
	// The write prompt's frappe-ui Button is styled under .fac-fui, as in the widget.
	css: { postcss: { plugins: frappeUiPostcssPlugins() } },
	build: {
		outDir: resolve(import.meta.dirname, "../../public/chat/page-app"),
		emptyOutDir: true,
		manifest: true,
		sourcemap: false,
		target: "es2019",
		cssTarget: "es2015",
		rolldownOptions: {
			input: { main: resolve(import.meta.dirname, "src/pageApp/main.js") },
			external: (id) => id.startsWith("~icons/"),
			output: {
				entryFileNames: "assets/[name].[hash].js",
				chunkFileNames: "assets/[name].[hash].js",
				assetFileNames: "assets/[name].[hash].[ext]",
			},
		},
	},
});
