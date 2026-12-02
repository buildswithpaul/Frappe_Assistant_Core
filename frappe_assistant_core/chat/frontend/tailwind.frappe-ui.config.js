import preset from "frappe-ui/tailwind";

// frappe-ui's own Tailwind build, compiled into src/styles/frappe-ui.css and scoped to .fac-fui
// (build/postcssScope.js). FAC's tailwind.config.js stays as it is, so no other page changes.
/** @type {import('tailwindcss').Config} */
export default {
	presets: [preset],
	corePlugins: { preflight: false },
	darkMode: ["selector", '[data-theme="dark"]'],
	// The preset safelists prose/prose-v3 for frappe-ui's text editor, which Connections never uses.
	safelist: [],
	// Not the package's `content` export, which also scans the editor, charts, calendar and docs
	// theme. Connections uses Button, Badge, Switch, Checkbox, TextInput, TabButtons, Dropdown,
	// Tooltip and Dialog, and every file they import lives in these three folders.
	content: [
		"./node_modules/frappe-ui/src/{components,composables,utils}/**/*.{vue,js,ts}",
		"./src/components/settings/connections/**/*.{vue,js}",
		"./src/components/settings/ConnectionsSettings.vue",
		"./src/views/ConnectionsView.vue",
	],
};
