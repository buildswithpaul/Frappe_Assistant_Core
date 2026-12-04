import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import { readFileSync } from "fs";
import { resolve } from "path";
import frappeui from "frappe-ui/vite";
import { VitePWA } from "vite-plugin-pwa";
import { fsAllow } from "./build/fsAllow.js";
import { keepFirstScreen } from "./build/pwaPrecache.js";
import { buttonTooltipShim } from "./build/buttonTooltipPlugin.js";

const OUT_DIR = resolve(import.meta.dirname, "../../public/chat/spa");
const SPA_BASE = "/assets/frappe_assistant_core/chat/spa/";

export default defineConfig({
	plugins: [
		frappeui({
			frappeProxy: true,
			lucideIcons: false,
			jinjaBootData: true,
			buildConfig: {
				indexHtmlPath: "../../www/copilot.html",
				emptyOutDir: true,
				// No sourcemaps. Frappe serves everything under public/ statically, so a
				// shipped .map hands out the full source of a proprietary app; "hidden"
				// only drops the sourceMappingURL comment and still leaves the file
				// fetchable. Build locally with sourcemap:true to symbolize a stack trace.
				sourcemap: false,
				outDir: "../../public/chat/spa",
				baseUrl: SPA_BASE,
			},
		}),
		// No FAC Button takes a tooltip (src/ui/noButtonTooltip.spec.js): keep reka-ui's tooltip, about
		// 25 kB gzip, out of the chat view's first screen. vitest keeps the real one, so a Button given a
		// tooltip (also through v-bind, h(Button, ...) or a frappe-ui TextEditor, whose own Buttons pass
		// one) would throw at render in production while the specs stay green: the guard covers the
		// first two, and adopting TextEditor needs the shim reconsidered first.
		buttonTooltipShim(),
		vue(),
		// Installable app (PWA), following Raven's setup. The manifest and offline page
		// are static files in public/; the worker is src/sw.js, served at /copilot/sw.js
		// by chat/service_worker.py so its scope covers the SPA's pages.
		VitePWA({
			strategies: "injectManifest",
			srcDir: "src",
			filename: "sw.js",
			injectRegister: false, // registered in src/utils/serviceWorker.js
			manifest: false, // public/manifest.webmanifest, linked from index.html
			injectManifest: {
				globPatterns: ["**/*.{js,css,html,woff2,png,svg,webmanifest}"],
				// The built index.html is an unrendered Jinja shell; the page comes from /copilot.
				// The iPhone launch screens are read by iOS from the page's links, never by the app:
				// precaching all 22 would download them on every device.
				globIgnores: ["index.html", "splash/**"],
				// Precache entries are relative to the build directory; the page requests
				// them under the asset base.
				modifyURLPrefix: { "": SPA_BASE },
				manifestTransforms: [
					async (entries) => {
						const viteManifest = JSON.parse(readFileSync(`${OUT_DIR}/.vite/manifest.json`, "utf8"));
						return { manifest: keepFirstScreen(entries, viteManifest, SPA_BASE) };
					},
				],
				maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
			},
			devOptions: { enabled: false },
		}),
	],
	// A personal page's frame loads public/js/fac_page_frame.js by URL; this build's id busts the
	// browser's copy, since the same `npm run build` rebuilds it.
	define: { __FAC_BUILD_ID__: JSON.stringify(Date.now().toString(36)) },
	resolve: {
		// The `@fui/` entry reaches frappe-ui components by file: the package `exports` only
		// exposes the barrel. Exact regexes, since the object form prefix-matches.
		alias: [
			{ find: /^@fui\//, replacement: resolve(import.meta.dirname, "node_modules/frappe-ui/src/components") + "/" },
			{ find: /^@\//, replacement: resolve(import.meta.dirname, "src") + "/" },
		],
	},
	server: { fs: { allow: fsAllow } },
	build: {
		rolldownOptions: {
			output: {
				// Use proper naming for long-term caching
				chunkFileNames: "assets/[name].[hash].js",
				entryFileNames: "assets/[name].[hash].js",
				assetFileNames: "assets/[name].[hash].[ext]",
			},
		},
		// Generate manifest for dynamic chunk resolution
		manifest: true,
		// Ensure proper target for modern browsers
		target: "es2015",
	},
});
