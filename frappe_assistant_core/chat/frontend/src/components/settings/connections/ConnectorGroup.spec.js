import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";

const list = vi.fn();
const listConnectors = vi.fn();
const remove = vi.fn();
const showError = vi.fn();
const route = { query: {} };

vi.mock("@/api/client", () => {
	const api = {
		connections: {
			list: (...a) => list(...a),
			listConnectors: (...a) => listConnectors(...a),
			remove: (...a) => remove(...a),
			getConnectSession: vi.fn(),
		},
	};
	return { api, default: api };
});
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({ showError: (...a) => showError(...a), showSuccess: vi.fn() }),
}));
vi.mock("@/stores/userStore", () => ({ useUserStore: () => ({ mcpEndpointUrl: "" }) }));
vi.mock("vue-router", () => ({
	useRoute: () => route,
	useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));

import ConnectorGroup from "./ConnectorGroup.vue";
import ConnectionsSettings from "@/components/settings/ConnectionsSettings.vue";

const row = (server_name, extra = {}) => ({
	server_name,
	endpoint_url: `https://${server_name}.example/mcp`,
	auth_type: "MCPOAuth",
	status: "Active",
	...extra,
});

// Production: AR's connections.list returns connector rows with `connector` set (Plan 2).
const GMAIL = row("Gmail", { connector: "google-workspace", connector_app: "gmail" });
const DRIVE = row("Drive", { connector: "google-workspace", connector_app: "drive" });
const ACME = row("Acme", { auth_type: "APIKey" });

const mountSettings = () =>
	mount(ConnectionsSettings, {
		attachTo: document.body,
		global: {
			stubs: { ConnectWizard: true, ExternalClientsPanel: true, ConnectorDrawer: true, RemoveConfirmDialog: true },
		},
	});

// The ⋯ menus are frappe-ui's Dropdown, which renders its items in a portal on the body.
const menuLabels = () => [...document.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent.trim());
async function pickFrom(trigger, label) {
	await trigger.trigger("click");
	[...document.querySelectorAll('[role="menuitem"]')].find((item) => item.textContent.trim() === label).click();
	await flushPromises();
}
const groupMenu = (w) => w.find('.connector-group__head [data-test="row-menu-trigger"]');
const rowMenu = (card) => card.find('[data-test="row-menu-trigger"]');
const confirmDialog = (w) => w.findComponent({ name: "RemoveConfirmDialog" });

// Hooks run last-registered first: unmount each page, then clear what its portals left behind.
afterEach(() => document.body.replaceChildren());
enableAutoUnmount(afterEach);

beforeEach(() => {
	setActivePinia(createPinia());
	route.query = {};
	remove.mockReset().mockResolvedValue({});
	showError.mockReset();
	listConnectors.mockReset().mockResolvedValue({
		supported: true,
		connectors: [
			{ slug: "google-workspace", title: "Google Workspace", icon: "https://x.example/g.svg", apps: [] },
		],
	});
});

describe("ConnectorGroup on the connections page", () => {
	it("groups two connector rows under one header with the catalog title and icon", async () => {
		list.mockResolvedValue({ connections: [GMAIL, DRIVE] });
		const w = mountSettings();
		await flushPromises();
		const groups = w.findAll('[data-test="connector-group"]');
		expect(groups).toHaveLength(1);
		expect(groups[0].find(".connector-group__title").text()).toBe("Google Workspace");
		// The shared logo's light plate (Ruling U2) keeps a dark brand fill visible in dark mode.
		const logo = groups[0].find('.connector-group__head .connector-logo__plate [data-test="logo-image"]');
		expect(logo.attributes("src")).toBe("https://x.example/g.svg");
		expect(groups[0].findAll('[data-test="connection-card"]')).toHaveLength(2);
	});

	it("leaves a row without a connector ungrouped", async () => {
		list.mockResolvedValue({ connections: [GMAIL, DRIVE, ACME] });
		const w = mountSettings();
		await flushPromises();
		const cards = w.findAll('[data-test="connection-card"]');
		expect(cards).toHaveLength(3);
		const grouped = w.find('[data-test="connector-group"]').findAll('[data-test="connection-card"]');
		expect(grouped).toHaveLength(2);
		expect(w.findAll('[data-test="connector-group"]')).toHaveLength(1);
		expect(w.find('[data-test="connector-group"]').text()).not.toContain("Acme");
	});

	it("still groups a retired connector under its slug", async () => {
		list.mockResolvedValue({
			connections: [row("Old", { connector: "retired-suite" }), row("Older", { connector: "retired-suite" })],
		});
		const w = mountSettings();
		await flushPromises();
		expect(w.find(".connector-group__title").text()).toBe("retired-suite");
		expect(w.find('.connector-group__head [data-test="logo-letter"]').exists()).toBe(true);
	});

	it("group Reconnect reconnects with the first row that needs it", async () => {
		// Production: begin_mcp_reauth expiry marks rows "Token Expired"; Gmail is still healthy here.
		const expired = (r) => ({ ...r, status: "Token Expired" });
		list.mockResolvedValue({ connections: [GMAIL, expired(DRIVE), expired(row("Calendar", { connector: "google-workspace" }))] });
		const w = mountSettings();
		await flushPromises();
		// The group's one fix stands in its header, no menu to open.
		await w.find('[data-test="group-reconnect"]').trigger("click");
		expect(w.findComponent({ name: "ConnectWizard" }).props("reauthServerName")).toBe("Drive");
	});

	it("a healthy group shows no Reconnect", async () => {
		list.mockResolvedValue({ connections: [GMAIL, DRIVE] });
		const w = mountSettings();
		await flushPromises();
		expect(w.find('[data-test="group-reconnect"]').exists()).toBe(false);
		await groupMenu(w).trigger("click");
		expect(menuLabels()).toEqual(["Remove"]);
	});

	it("Remove asks once, then removes every row", async () => {
		list.mockResolvedValue({ connections: [GMAIL, DRIVE, ACME] });
		const w = mountSettings();
		await flushPromises();
		await pickFrom(groupMenu(w), "Remove");
		expect(remove).not.toHaveBeenCalled();
		const dialog = confirmDialog(w);
		expect(dialog.props("open")).toBe(true);
		expect(dialog.props("title")).toBe("Remove Google Workspace?");
		dialog.vm.$emit("confirm");
		await flushPromises();
		expect(remove.mock.calls.map((c) => c[0])).toEqual(["Gmail", "Drive"]);
	});

	it("a failed remove still tries the rest, reports the count and reloads", async () => {
		const CAL = row("Calendar", { connector: "google-workspace" });
		list.mockResolvedValue({ connections: [GMAIL, DRIVE, CAL] });
		remove.mockImplementation((name) => (name === "Drive" ? Promise.reject(new Error("boom")) : Promise.resolve({})));
		const w = mountSettings();
		await flushPromises();
		list.mockClear();
		await pickFrom(groupMenu(w), "Remove");
		confirmDialog(w).vm.$emit("confirm");
		await flushPromises();
		expect(remove.mock.calls.map((c) => c[0])).toEqual(["Gmail", "Drive", "Calendar"]);
		expect(showError).toHaveBeenCalledWith("Removed 2 of 3 Google Workspace apps. Drive: boom");
		expect(list).toHaveBeenCalledTimes(1);
		const menus = w.findAll('[data-test="connection-card"] [data-test="row-menu-trigger"]');
		expect(menus).toHaveLength(3);
		expect(menus.every((m) => m.attributes("disabled") === undefined)).toBe(true);
	});

	it("marks every row of the group busy while removing", async () => {
		list.mockResolvedValue({ connections: [GMAIL, DRIVE] });
		let release;
		remove.mockImplementation(() => new Promise((r) => (release = r)));
		const w = mountSettings();
		await flushPromises();
		await pickFrom(groupMenu(w), "Remove");
		confirmDialog(w).vm.$emit("confirm");
		await flushPromises();
		const menus = w.findAll('[data-test="connection-card"] [data-test="row-menu-trigger"]');
		expect(menus).toHaveLength(2);
		expect(menus.every((m) => m.attributes("disabled") !== undefined)).toBe(true);
		release({});
	});

	it("fetches the catalog once for the page", async () => {
		list.mockResolvedValue({ connections: [GMAIL, DRIVE] });
		mountSettings();
		await flushPromises();
		expect(listConnectors).toHaveBeenCalledTimes(1);
	});
});

describe("a connector group under one header", () => {
	const expired = (r) => ({ ...r, status: "Token Expired" });
	// Each row event and the menu item that sends it.
	const LABELS = { toggle: "Disable", remove: "Remove", test: "Test" };
	const groupOf = async (connections) => {
		list.mockResolvedValue({ connections });
		const w = mountSettings();
		await flushPromises();
		return w;
	};

	it("shows its apps under the header, with nothing to unfold", async () => {
		const w = await groupOf([GMAIL, DRIVE]);
		expect(w.find('[data-test="group-toggle"]').exists()).toBe(false);
		expect(w.find('[data-test="group-summary"]').text()).toBe("2 apps · one sign-in");
		expect(w.find('[data-test="group-health"]').text()).toBe("Working");
		expect(w.find('[data-test="group-rows"]').findAll('[data-test="connection-card"]')).toHaveLength(2);
	});

	it("an expired sign-in puts the group's one fix in its header", async () => {
		const w = await groupOf([GMAIL, expired(DRIVE)]);
		expect(w.find('[data-test="connector-group"]').classes()).toContain("needs-attention");
		expect(w.find('[data-test="group-health"]').text()).toBe("Sign in again");
		expect(w.find('[data-test="group-summary"]').text()).toBe("2 apps · one sign-in · 1 needs attention");
		expect(w.findComponent('[data-test="group-reconnect"]').props("variant")).toBe("solid");
		// The rows leave the fix to the header: one sign-in, one button.
		expect(w.find('[data-test="group-rows"] [data-test="reconnect"]').exists()).toBe(false);
	});

	it("test_compact_row_has_no_hostname_and_menu_actions_emit", async () => {
		const w = await groupOf([GMAIL, DRIVE]);
		const card = w.find('[data-test="connection-card"]');
		expect(card.find(".connection-row__host").exists()).toBe(false);
		expect(card.text()).not.toContain("example");
		expect(card.find('[data-test="status"]').exists()).toBe(true);
		const connection = w.findAllComponents({ name: "ConnectionCard" })[0];
		// Same events and payloads as the standalone row's menu.
		for (const [key, label] of Object.entries(LABELS)) {
			await pickFrom(rowMenu(card), label);
			expect(connection.emitted(key)).toEqual([["Gmail"]]);
		}
		expect(card.find('[data-test="open"]').exists()).toBe(true);
	});

	it("a grouped row never offers Edit: connector rows are not hand-entered", async () => {
		const w = await groupOf([row("Gmail", { connector: "x", auth_type: "APIKey" }), row("Drive", { connector: "x" })]);
		await rowMenu(w.find('[data-test="connection-card"]')).trigger("click");
		expect(menuLabels()).toContain("Test");
		expect(menuLabels()).not.toContain("Edit");
	});

	it("test_standalone_row_keeps_hostname", async () => {
		const w = await groupOf([GMAIL, ACME]);
		const [connector, ordinary] = w.findAll('[data-test="connection-card"]');
		expect(connector.find(".connection-row__host").text()).toBe("gmail.example");
		expect(ordinary.find(".connection-row__host").text()).toBe("acme.example");
		await rowMenu(ordinary).trigger("click");
		expect(menuLabels()).toEqual(["Disable", "Edit", "Remove", "Test"]);
	});
});

describe("a single-app connector on the connections page", () => {
	it("is one row with the catalog logo and no group header", async () => {
		list.mockResolvedValue({ connections: [GMAIL, ACME] });
		const w = mountSettings();
		await flushPromises();
		expect(w.find('[data-test="connector-group"]').exists()).toBe(false);
		const [connector, ordinary] = w.findAll('[data-test="connection-card"]');
		expect(connector.find('[data-test="logo-image"]').attributes("src")).toBe("https://x.example/g.svg");
		expect(ordinary.find('[data-test="logo-letter"]').exists()).toBe(true);
	});
});

describe("ConnectionCard on a connector row", () => {
	it("hides Edit but keeps Test, toggle and Remove", async () => {
		// An APIKey row would normally offer Edit; a connector row must not.
		list.mockResolvedValue({ connections: [row("Gmail", { connector: "google-workspace", auth_type: "APIKey" }), ACME] });
		const w = mountSettings();
		await flushPromises();
		const [connector, ordinary] = w.findAll('[data-test="connection-card"]');
		await rowMenu(connector).trigger("click");
		expect(menuLabels()).toEqual(["Disable", "Remove", "Test"]);
		document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
		await flushPromises();
		await rowMenu(ordinary).trigger("click");
		expect(menuLabels()).toContain("Edit");
	});
});

describe("ConnectorGroup summary and health", () => {
	const mountGroup = (rows) =>
		mount(ConnectorGroup, { props: { title: "Google Workspace", rows: rows.map((r) => ({ ...r })) } });
	const summaryOf = (w) => w.find('[data-test="group-summary"]').text();
	const healthOf = (w) => w.find('[data-test="group-health"]').text();

	it("says one sign-in, and Working, when every app is on and healthy", () => {
		const w = mountGroup([GMAIL, DRIVE]);
		expect(summaryOf(w)).toBe("2 apps · one sign-in");
		expect(healthOf(w)).toBe("Working");
	});

	it("counts an Error row and does not claim the group is working", () => {
		const w = mountGroup([GMAIL, { ...DRIVE, status: "Error" }]);
		expect(summaryOf(w)).toBe("2 apps · one sign-in · 1 needs attention");
		expect(healthOf(w)).toBe("Needs attention");
		expect(w.classes()).toContain("needs-attention");
	});

	it("uses the plural when several apps need attention", () => {
		const bad = (r) => ({ ...r, status: "Error" });
		expect(summaryOf(mountGroup([bad(GMAIL), bad(DRIVE)]))).toBe("2 apps · one sign-in · 2 need attention");
	});

	it("names how many apps are off", () => {
		const w = mountGroup([GMAIL, { ...DRIVE, enabled: false }]);
		expect(summaryOf(w)).toBe("2 apps · one sign-in · 1 off");
		expect(w.classes()).not.toContain("needs-attention");
		expect(healthOf(mountGroup([{ ...GMAIL, enabled: false }, { ...DRIVE, enabled: false }]))).toBe("Off");
	});

	it("updates the header when attention appears after it mounted", async () => {
		const w = mountGroup([GMAIL, DRIVE]);
		await w.setProps({ rows: [GMAIL, { ...DRIVE, status: "Error" }] });
		expect(summaryOf(w)).toBe("2 apps · one sign-in · 1 needs attention");
	});
});

describe("logos and Add an app on the connected list", () => {
	// AR's catalog listing (catalog.py _listing): the connector's apps each carry their own icon.
	const WORKSPACE = {
		slug: "google-workspace",
		title: "Google Workspace",
		icon: "https://x.example/g.svg",
		plan_allowed: true,
		apps: [
			{ app_key: "gmail", app_name: "Gmail", icon: "https://x.example/gmail.png", state: "connected" },
			{ app_key: "drive", app_name: "Google Drive", icon: "https://x.example/drive.png", state: "connected" },
			{ app_key: "docs", app_name: "Google Docs", icon: "https://x.example/docs.png", state: "available" },
		],
	};
	const NOTION = {
		slug: "notion",
		title: "Notion",
		icon: "https://x.example/notion-co.svg",
		plan_allowed: true,
		apps: [{ app_key: "notion", app_name: "Notion", icon: "https://x.example/notion.png", state: "connected" }],
	};
	const NOTION_ROW = row("Notion", { connector: "notion", connector_app: "notion" });

	const mountWith = async (connections) => {
		listConnectors.mockResolvedValue({ supported: true, connectors: [WORKSPACE, NOTION] });
		list.mockResolvedValue({ connections });
		const w = mountSettings();
		await flushPromises();
		return w;
	};
	const logoOf = (card) => card.find('[data-test="logo-image"]').attributes("src");

	it("every row shows its app's logo", async () => {
		const w = await mountWith([GMAIL, DRIVE, NOTION_ROW, ACME]);
		const [gmail, drive, notion, acme] = w.findAll('[data-test="connection-card"]');
		expect(logoOf(gmail)).toBe("https://x.example/gmail.png");
		expect(logoOf(drive)).toBe("https://x.example/drive.png");
		expect(logoOf(notion)).toBe("https://x.example/notion.png");
		// A connection added by URL belongs to no catalog app: its letter stands in.
		expect(acme.find('[data-test="logo-letter"]').text()).toBe("A");
		// The group's own header keeps the connector's logo.
		expect(w.find('.connector-group__head [data-test="logo-image"]').attributes("src")).toBe("https://x.example/g.svg");
	});

	it("a group header offers Add an app with no app chosen", async () => {
		const w = await mountWith([GMAIL, DRIVE]);
		await w.find('[data-test="group-add"]').trigger("click");
		const drawer = w.findComponent({ name: "ConnectorDrawer" });
		expect(drawer.exists()).toBe(true);
		expect(drawer.props("connector").slug).toBe("google-workspace");
		// No chosen app: the panel ticks the operator's defaults (connectorState.initialSelection).
		expect(drawer.props("chosenAppKey")).toBeNull();
	});

	it("offers no Add an app once every app of the connector is connected", async () => {
		listConnectors.mockResolvedValue({
			supported: true,
			connectors: [{ ...WORKSPACE, apps: WORKSPACE.apps.slice(0, 2) }],
		});
		list.mockResolvedValue({ connections: [GMAIL, DRIVE] });
		const w = mountSettings();
		await flushPromises();
		expect(w.find('[data-test="group-add"]').exists()).toBe(false);
	});
});
