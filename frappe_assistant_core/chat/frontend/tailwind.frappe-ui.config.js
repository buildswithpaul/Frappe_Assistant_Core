import preset from "frappe-ui/tailwind";

// src/styles/frappeUiContent.spec.js fails when a component FAC renders, or a file it imports,
// sits outside these folders.
export const FUI_COMPONENT_DIRS = [
	"Badge",
	"Button",
	"Checkbox",
	"Dialog",
	"Dropdown",
	"Icon",
	"InputLabeling",
	"ItemListRow",
	"Menu",
	"Spinner",
	"Switch",
	"TabButtons",
	"TextInput",
	"Textarea",
	"Tooltip",
];

// frappe-ui's own Tailwind build, compiled into src/styles/frappe-ui.css and scoped to .fac-fui
// (build/postcssScope.js). FAC's tailwind.config.js stays as it is, so no other page changes.
/** @type {import('tailwindcss').Config} */
export default {
	presets: [preset],
	corePlugins: { preflight: false },
	darkMode: ["selector", '[data-theme="dark"]'],
	// The preset safelists prose/prose-v3 for frappe-ui's text editor, which Connections never uses.
	safelist: [],
	// Nor do the cards: "prose" reaches the content only from Textarea's comments and spec text, and
	// would add the typography plugin's whole .prose sheet (about 2.3 kB gzip) to the chat view.
	blocklist: ["prose"],
	// Only the frappe-ui components FAC renders, and the files they import: scanning the whole package
	// generates utilities for components FAC never ships. Connections uses Badge, Button, Checkbox,
	// Dialog, Dropdown, Switch, TabButtons and TextInput; the cards use Textarea too. Dropdown pulls in
	// Menu, ItemListRow and Icon; the inputs, InputLabeling; Button, Spinner and Tooltip; TabButtons,
	// shared/tabs. The type-only files, composables and utils they import carry no class names.
	content: [
		`./node_modules/frappe-ui/src/components/{${FUI_COMPONENT_DIRS.join(",")}}/**/*.{vue,js,ts}`,
		"./node_modules/frappe-ui/src/components/shared/{action,nativeElements,route}.ts",
		"./node_modules/frappe-ui/src/components/shared/tabs/**/*.{vue,ts}",
		"./src/components/settings/connections/**/*.{vue,js}",
		"./src/components/settings/ConnectionsSettings.vue",
		"./src/views/ConnectionsView.vue",
		"./src/components/marketplace/**/*.{vue,js}",
		"./src/views/MarketplaceView.vue",
		"./src/components/chat/interactions/**/*.{vue,js}",
		"./src/components/chat/pages/PageWritePrompt.vue",
		"./src/widget/panel/BrowserToolConfirm.vue",
		"./src/ui/**/*.js",
	],
};
