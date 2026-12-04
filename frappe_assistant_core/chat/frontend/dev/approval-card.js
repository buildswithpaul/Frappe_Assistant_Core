// Dev-only harness: the real cards with fixed blocks, so they can be checked without FAC Cloud.
// See approval-card.html for how to start it. Query parameters:
//   set=cards|records   every card type (default), or the batch approval card's record checks (#34411)
//   mode=spa|widget     the chat app's styles on the page, or the Desk widget's: the cards in a
//                       shadow root styled by the BUILT widget sheet (run `npm run build:widget` first)
//   theme=light|dark|contrast   high contrast is an SPA setting; the widget follows Desk's light/dark
import { createApp, h, ref } from "vue";
import { createPinia } from "pinia";
import { TELEPORT_TARGET_KEY } from "@/composables/useTeleportTarget";
import { FUI_SCOPE } from "@/constants/frappeUiScope.js";
import ApprovalCard from "@/components/chat/interactions/ApprovalCard.vue";
import { cardFixtures } from "./cardFixtures.js";
import { recordFixtures } from "./recordFixtures.js";

const params = new URLSearchParams(location.search);
const set = params.get("set") === "records" ? "records" : "cards";
const mode = params.get("mode") === "widget" ? "widget" : "spa";
const theme = ["dark", "contrast"].includes(params.get("theme")) ? params.get("theme") : "light";

// A small mark for this site's chip, as the boot's `site_logo` would give it.
window.site_logo =
	"data:image/svg+xml," +
	encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><rect width="20" height="20" rx="4" fill="#0089ff"/><path d="M6 5h8v2.4H8.6v2h4.6v2.4H8.6V15H6z" fill="#fff"/></svg>');

const recordSections = recordFixtures.map((fixture) => ({
	id: fixture.id,
	title: fixture.title,
	component: ApprovalCard,
	props: { block: { id: fixture.id, interrupts: [{ id: "i1", reason: { type: "approval" } }], ...fixture.block } },
}));
const sections = (set === "records" ? recordSections : cardFixtures).filter((s) => mode === "spa" || !s.spaOnly);

const HARNESS_CSS = `
.harness { max-width: 720px; margin: 0 auto; padding: 16px; box-sizing: border-box; }
.harness h1 { font-size: 18px; margin: 0 0 8px; }
.harness h2 { font-size: 13px; font-weight: 600; margin: 28px 0 6px; color: var(--ql-text-secondary); }
.harness pre { font-size: 11px; white-space: pre-wrap; }
.harness .pwp-host { position: relative; min-height: 300px; }
`;
// The widget panel's type base (PanelApp's .panel-shell) and its message padding.
const WIDGET_CSS = `
.harness { max-width: none; padding: 10px 12px; background: var(--ql-bg); color: var(--ql-text);
	font-family: var(--ql-font-sans); font-size: 14px; line-height: 1.55; }
`;

const Harness = {
	setup() {
		const events = ref([]);
		const log = (kind) => (...args) => events.value.unshift(`${kind} ${JSON.stringify(args)}`);
		const listeners = { onApprove: log("approve"), onReject: log("reject"), onRespond: log("respond"), onDecide: log("decide") };
		const card = (s) => h(s.component, { ...s.props, ...listeners });
		return () =>
			h("main", { class: "harness" }, [
				h("h1", `Card harness (dev only): ${set}, ${mode}, ${theme}`),
				...sections.map((s) =>
					h("section", { id: s.id, "data-fixture": s.id }, [
						h("h2", s.title),
						s.spaOnly ? h("div", { class: "pwp-host" }, [card(s)]) : card(s),
					]),
				),
				h("section", { id: "events" }, [h("h2", "Events"), h("pre", { "data-test": "events" }, events.value.join("\n"))]),
			]);
	},
};

function addStyle(parent, css) {
	const style = document.createElement("style");
	style.textContent = css;
	parent.appendChild(style);
}

function builtWidgetSheet() {
	const sheets = Object.values(
		import.meta.glob("../../../public/chat/widget-app/assets/style.*.css", { query: "?raw", import: "default", eager: true }),
	);
	if (sheets.length !== 1) throw new Error(`Expected one built widget sheet, found ${sheets.length}: run npm run build:widget`);
	return sheets[0];
}

async function mountSpa() {
	await Promise.all([
		import("@/styles/fonts.css"),
		import("@/styles/tailwind.css"),
		import("@/styles/quiet-ledger.css"),
		import("@/styles/robot.css"),
	]);
	document.documentElement.setAttribute("data-theme", theme === "contrast" ? "high-contrast" : theme);
	document.documentElement.classList.toggle("high-contrast", theme === "contrast");
	addStyle(document.head, `body { margin: 0; background: var(--ql-bg); color: var(--ql-text); }${HARNESS_CSS}`);
	const app = createApp(Harness).use(createPinia());
	const portal = document.createElement("div");
	portal.className = FUI_SCOPE;
	document.body.appendChild(portal);
	app.provide(Symbol.for("frappe-ui:portal-target"), portal);
	app.mount("#app");
}

// As src/widget/panel/main.js mounts the panel: a shadow root whose host carries Desk's data-theme
// (mirrorDeskTheme), the built sheet inside it, and frappe-ui's portal target in the root.
function mountWidget() {
	document.documentElement.setAttribute("data-theme", theme === "dark" ? "dark" : "light");
	document.body.style.cssText = `margin: 0; background: ${theme === "dark" ? "#1c1c1c" : "#f3f3f3"};`;
	const host = document.createElement("div");
	host.id = "fac-widget-panel";
	host.setAttribute("data-theme", theme === "dark" ? "dark" : "light");
	// Outer styles beat :host rules: lay the panel out in the page instead of fixed in a corner.
	host.style.cssText = "position: static; display: block; width: 400px; height: auto; max-height: none; margin: 16px auto;";
	document.getElementById("app").appendChild(host);
	const root = host.attachShadow({ mode: "open" });
	addStyle(root, builtWidgetSheet());
	addStyle(root, HARNESS_CSS + WIDGET_CSS);
	const mountEl = document.createElement("div");
	const overlay = document.createElement("div");
	overlay.className = "fac-overlay";
	const portal = document.createElement("div");
	portal.className = FUI_SCOPE;
	root.append(mountEl, overlay, portal);
	const app = createApp(Harness).use(createPinia());
	app.provide(TELEPORT_TARGET_KEY, overlay);
	app.provide(Symbol.for("frappe-ui:portal-target"), portal);
	app.mount(mountEl);
}

await (mode === "widget" ? mountWidget() : mountSpa());
document.body.dataset.ready = "1";
