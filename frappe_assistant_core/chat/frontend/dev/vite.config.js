// Dev-only server for the harness pages in dev/ (dev/approval-card.html). `npm run build` uses
// vite.config.js and vite.widget.config.js, whose inputs don't include dev/, so nothing here ships.
import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import { resolve } from "path";
import { fsAllow } from "../build/fsAllow.js";

const FRONTEND = resolve(import.meta.dirname, "..");

export default defineConfig({
	root: FRONTEND,
	// Widget mode styles the cards with the built widget sheet, whose scoped rules carry production
	// scope ids (file path + source). The same generator here makes the dev ids match them.
	plugins: [vue({ features: { componentIdGenerator: "filepath-source" } })],
	resolve: {
		alias: [
			{ find: /^@\/api\/client$/, replacement: resolve(import.meta.dirname, "mockApi.js") },
			{ find: /^@fui\//, replacement: resolve(FRONTEND, "node_modules/frappe-ui/src/components") + "/" },
			{ find: /^@\//, replacement: resolve(FRONTEND, "src") + "/" },
		],
	},
	server: {
		strictPort: true,
		fs: { allow: [...fsAllow, resolve(FRONTEND, "../../public/chat/widget-app")] },
	},
});
