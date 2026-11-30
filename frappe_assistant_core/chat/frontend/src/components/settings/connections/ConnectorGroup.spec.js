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
		await w.find('[data-test="group-reconnect"]').trigger("click");
		expect(w.findComponent({ name: "ConnectWizard" }).props("reauthServerName")).toBe("Drive");
	});

	it("a healthy group shows no Reconnect", async () => {
		list.mockResolvedValue({ connections: [GMAIL, DRIVE] });
		const w = mountSettings();
		await flushPromises();
		expect(w.find('[data-test="group-reconnect"]').exists()).toBe(false);
		expect(w.find('[data-test="group-remove"]').exists()).toBe(true);
	});

	it("Remove asks once, then removes every row", async () => {
		list.mockResolvedValue({ connections: [GMAIL, DRIVE, ACME] });
		const w = mountSettings();
		await flushPromises();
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
		await w.find('[data-test="group-remove"]').trigger("click");
		w.findComponent({ name: "ConfirmModal" }).vm.$emit("confirm");
		await flushPromises();
		expect(remove.mock.calls.map((c) => c[0])).toEqual(["Gmail", "Drive", "Calendar"]);
		expect(showError).toHaveBeenCalledWith("Removed 2 of 3 Google Workspace apps. Drive: boom");
		expect(list).toHaveBeenCalledTimes(1);
		expect(w.findAll('[data-test="connection-card"]').every((c) => !c.find('[data-test="toggle"]').attributes("disabled"))).toBe(true);
	});

	it("marks every row of the group busy while removing", async () => {
		list.mockResolvedValue({ connections: [GMAIL, DRIVE] });
		let release;
		remove.mockImplementation(() => new Promise((r) => (release = r)));
		const w = mountSettings();
		await flushPromises();
		await w.find('[data-test="group-remove"]').trigger("click");
		w.findComponent({ name: "ConfirmModal" }).vm.$emit("confirm");
		await flushPromises();
		const toggles = w.findAll('[data-test="toggle"]');
		expect(toggles).toHaveLength(2);
		expect(toggles.every((t) => t.attributes("disabled") !== undefined)).toBe(true);
		release({});
	});

	it("fetches the catalog once for the page", async () => {
		list.mockResolvedValue({ connections: [GMAIL, DRIVE] });
		mountSettings();
		await flushPromises();
		expect(listConnectors).toHaveBeenCalledTimes(1);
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
