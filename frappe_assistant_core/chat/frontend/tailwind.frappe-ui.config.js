import preset, { content } from "frappe-ui/tailwind";

// frappe-ui's own Tailwind build, compiled into src/styles/frappe-ui.css and scoped to .fac-fui
// (build/postcssScope.js). FAC's tailwind.config.js stays as it is, so no other page changes.
/** @type {import('tailwindcss').Config} */
export default {
	presets: [preset],
	corePlugins: { preflight: false },
	darkMode: ["selector", '[data-theme="dark"]'],
	content: [
		...content,
		"./src/components/settings/connections/**/*.{vue,js}",
		"./src/components/settings/ConnectionsSettings.vue",
		"./src/views/ConnectionsView.vue",
	],
};
