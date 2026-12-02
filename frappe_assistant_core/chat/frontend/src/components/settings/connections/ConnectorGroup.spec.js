import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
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
		global: {
			stubs: { ConnectWizard: true, ExternalClientsPanel: true, ConnectorDrawer: true, ConfirmModal: true },
		},
	});

const openGroupMenu = (w) => w.find('.connector-group__head [data-test="row-menu-trigger"]').trigger("click");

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
		await openGroupMenu(w);
		await w.find('[data-test="group-reconnect"]').trigger("click");
		expect(w.findComponent({ name: "ConnectWizard" }).props("reauthServerName")).toBe("Drive");
	});

	it("a healthy group shows no Reconnect", async () => {
		list.mockResolvedValue({ connections: [GMAIL, DRIVE] });
		const w = mountSettings();
		await flushPromises();
		await openGroupMenu(w);
		expect(w.find('[data-test="group-reconnect"]').exists()).toBe(false);
		expect(w.find('[data-test="group-remove"]').exists()).toBe(true);
	});

	it("Remove asks once, then removes every row", async () => {
		list.mockResolvedValue({ connections: [GMAIL, DRIVE, ACME] });
		const w = mountSettings();
		await flushPromises();
		await openGroupMenu(w);
		await w.find('[data-test="group-remove"]').trigger("click");
		expect(remove).not.toHaveBeenCalled();
		const modal = w.findComponent({ name: "ConfirmModal" });
		expect(modal.props("open")).toBe(true);
		modal.vm.$emit("confirm");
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
		await openGroupMenu(w);
		await w.find('[data-test="group-remove"]').trigger("click");
		w.findComponent({ name: "ConfirmModal" }).vm.$emit("confirm");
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
		await openGroupMenu(w);
		await w.find('[data-test="group-remove"]').trigger("click");
		w.findComponent({ name: "ConfirmModal" }).vm.$emit("confirm");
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

describe("a connector group folds into one row", () => {
	const expired = (r) => ({ ...r, status: "Token Expired" });
	const groupOf = async (connections) => {
		list.mockResolvedValue({ connections });
		const w = mountSettings();
		await flushPromises();
		return w;
	};

	it("test_group_collapsed_shows_summary", async () => {
		const w = await groupOf([GMAIL, DRIVE]);
		const toggle = w.find('[data-test="group-toggle"]');
		expect(toggle.attributes("aria-expanded")).toBe("false");
		expect(w.find('[data-test="group-summary"]').text()).toBe("2 apps · all connected");
		const hidden = () => w.find('[data-test="group-rows"]').element.style.display === "none";
		expect(hidden()).toBe(true);
		await toggle.trigger("click");
		expect(toggle.attributes("aria-expanded")).toBe("true");
		expect(hidden()).toBe(false);
	});

	it("test_group_opens_when_an_app_needs_attention", async () => {
		const w = await groupOf([GMAIL, expired(DRIVE)]);
		expect(w.find('[data-test="group-toggle"]').attributes("aria-expanded")).toBe("true");
		expect(w.find('[data-test="group-summary"]').text()).toBe("1 needs attention");
		expect(w.find('[data-test="group-rows"]').element.style.display).not.toBe("none");
	});

	it("test_compact_row_has_no_hostname_and_menu_actions_emit", async () => {
		const w = await groupOf([GMAIL, DRIVE]);
		const card = w.find('[data-test="connection-card"]');
		expect(card.find(".connection-row__host").exists()).toBe(false);
		expect(card.text()).not.toContain("example");
		expect(card.find('[data-test="status"]').exists()).toBe(true);
		const connection = w.findAllComponents({ name: "ConnectionCard" })[0];
		// Same events and payloads as the standalone row's buttons.
		for (const key of ["toggle", "remove", "test"]) {
			await card.find('[data-test="row-menu-trigger"]').trigger("click");
			await card.find(`[data-test="${key}"]`).trigger("click");
			expect(connection.emitted(key)).toEqual([["Gmail"]]);
		}
		expect(card.find('[data-test="open"]').exists()).toBe(true);
	});

	it("a grouped row never offers Edit: connector rows are not hand-entered", async () => {
		const w = await groupOf([row("Gmail", { connector: "x", auth_type: "APIKey" }), row("Drive", { connector: "x" })]);
		const card = w.find('[data-test="connection-card"]');
		await card.find('[data-test="row-menu-trigger"]').trigger("click");
		expect(card.find('[data-test="edit"]').exists()).toBe(false);
	});

	it("test_standalone_row_keeps_hostname", async () => {
		const w = await groupOf([GMAIL, ACME]);
		const [connector, ordinary] = w.findAll('[data-test="connection-card"]');
		expect(connector.find(".connection-row__host").text()).toBe("gmail.example");
		expect(ordinary.find(".connection-row__host").text()).toBe("acme.example");
		expect(ordinary.find('[data-test="row-menu-trigger"]').exists()).toBe(false);
		for (const k of ["toggle", "edit", "remove", "test"]) expect(ordinary.find(`[data-test="${k}"]`).exists()).toBe(true);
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

	it("shows no per-row logo inside a multi-app group", async () => {
		list.mockResolvedValue({ connections: [GMAIL, DRIVE] });
		const w = mountSettings();
		await flushPromises();
		const rows = w.find('[data-test="connector-group"]').findAll('[data-test="connection-card"]');
		expect(rows.every((r) => !r.find(".connector-logo").exists())).toBe(true);
	});
});

describe("ConnectionCard on a connector row", () => {
	it("hides Edit but keeps Test, toggle and Remove", async () => {
		// An APIKey row would normally offer Edit; a connector row must not.
		list.mockResolvedValue({ connections: [row("Gmail", { connector: "google-workspace", auth_type: "APIKey" }), ACME] });
		const w = mountSettings();
		await flushPromises();
		const [connector, ordinary] = w.findAll('[data-test="connection-card"]');
		expect(connector.find('[data-test="edit"]').exists()).toBe(false);
		for (const k of ["test", "toggle", "remove"]) expect(connector.find(`[data-test="${k}"]`).exists()).toBe(true);
		expect(ordinary.find('[data-test="edit"]').exists()).toBe(true);
	});
});

describe("ConnectorGroup summary and auto-open", () => {
	const mountGroup = (rows) =>
		mount(ConnectorGroup, { props: { title: "Google Workspace", rows: rows.map((r) => ({ ...r })) } });
	const summaryOf = (w) => w.find('[data-test="group-summary"]').text();
	const isOpen = (w) => w.find('[data-test="group-toggle"]').attributes("aria-expanded") === "true";

	it("says all connected only when every app is on and healthy", () => {
		expect(summaryOf(mountGroup([GMAIL, DRIVE]))).toBe("2 apps · all connected");
	});

	it("counts an Error row, opens the group and does not claim all connected", () => {
		const w = mountGroup([GMAIL, { ...DRIVE, status: "Error" }]);
		expect(summaryOf(w)).toBe("1 needs attention");
		expect(isOpen(w)).toBe(true);
	});

	it("uses the plural when several apps need attention", () => {
		const bad = (r) => ({ ...r, status: "Error" });
		expect(summaryOf(mountGroup([bad(GMAIL), bad(DRIVE)]))).toBe("2 need attention");
	});

	it("names how many apps are off instead of all connected", () => {
		const w = mountGroup([GMAIL, { ...DRIVE, enabled: false }]);
		expect(summaryOf(w)).toBe("2 apps · 1 off");
		expect(w.find('[data-test="group-summary"]').classes()).not.toContain("is-attention");
	});

	it("opens a collapsed group when attention appears after it mounted", async () => {
		const w = mountGroup([GMAIL, DRIVE]);
		expect(isOpen(w)).toBe(false);
		await w.setProps({ rows: [GMAIL, { ...DRIVE, status: "Error" }] });
		expect(isOpen(w)).toBe(true);
		expect(summaryOf(w)).toBe("1 needs attention");
	});

	it("does not fold a group the person opened when attention clears", async () => {
		const w = mountGroup([GMAIL, { ...DRIVE, status: "Error" }]);
		await w.setProps({ rows: [GMAIL, DRIVE] });
		expect(isOpen(w)).toBe(true);
	});
});
