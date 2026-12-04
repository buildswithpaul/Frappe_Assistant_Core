import { createApp } from "vue";

import { initPwaInstall } from "@/composables/usePwaInstall";

import PageApp from "./PageApp.vue";

// The chat's tokens (quiet-ledger sets them on :root and [data-theme="dark"]).
import "@/styles/fonts.css";
import "@/styles/quiet-ledger.css";

const boot = window.fac_page_app;

// "automatic" follows the device; PageView then reads html[data-theme] like it does in Desk.
function themeFor(setting) {
	if (setting === "dark" || setting === "light") return setting;
	return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

document.documentElement.setAttribute("data-theme", themeFor(boot.theme));
// Before mount: the browser's install event can fire before any component exists.
initPwaInstall();
createApp(PageApp, { boot }).mount("#fac-page-app");
