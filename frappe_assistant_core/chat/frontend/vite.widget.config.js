import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import { resolve } from "path";
import { postcssShadowHost } from "./build/postcssShadowHost.js";
import { buttonTooltipShim } from "./build/buttonTooltipPlugin.js";
import { widgetGuards } from "./build/widgetGuards.js";
import { frappeUiPostcssPlugins } from "./build/frappeUiPostcss.js";

// The Desk widget: launcher entry (no Vue) that lazily imports the Vue panel.
// Everything renders inside shadow roots, so CSS is one file the panel links
// into its own root, retargeted from :root/[data-theme] to :host.
export default defineConfig({
	base: "/assets/frappe_assistant_core/chat/widget-app/",
	// PageFrame loads fac_page_frame.js?v=<this id>, busting the browser's copy after an upgrade.
	define: { __FAC_BUILD_ID__: JSON.stringify(Date.now().toString(36)) },
	plugins: [buttonTooltipShim(), widgetGuards(), vue()],
	resolve: {
		// Exact matches: the object form prefix-matches, which would rewrite subpath imports
		// such as vue-echarts/dist/csp/style.css.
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
	// frappe-ui's styles are scoped to .fac-fui first, then everything moves onto the shadow host.
	css: { postcss: { plugins: [...frappeUiPostcssPlugins(), postcssShadowHost()] } },
	build: {
		outDir: resolve(import.meta.dirname, "../../public/chat/widget-app"),
		emptyOutDir: true,
		manifest: true,
		cssCodeSplit: false,
		sourcemap: false,
		target: "es2019",
		// The SPA's CSS target (its build.target, es2015): frappe-ui's colours then get the SPA's
		// fallbacks, not es2019's extra display-p3 layers, and both surfaces lower CSS alike.
		cssTarget: "es2015",
		rolldownOptions: {
			input: { main: resolve(import.meta.dirname, "src/widget/main.js") },
			// widget_loader.js calls the entry's boot(); Vite defaults to dropping entry exports.
			preserveEntrySignatures: "exports-only",
			external: (id) => id.startsWith("~icons/"),
			output: {
				entryFileNames: "assets/[name].[hash].js",
				chunkFileNames: "assets/[name].[hash].js",
				assetFileNames: "assets/[name].[hash].[ext]",
			},
		},
	},
});
