import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { reactive } from "vue";

vi.mock("@/api/client", () => {
	const api = {
		connections: {
			list: vi.fn(),
			listConnectors: vi.fn(),
			test: vi.fn(),
			remove: vi.fn().mockResolvedValue({}),
			setEnabled: vi.fn().mockResolvedValue({}),
		},
		tools: { listPreferences: vi.fn().mockResolvedValue({ preferences: {} }) },
	};
	return { api, default: api };
});

const route = reactive({ query: {} });
vi.mock("vue-router", async (importOriginal) => ({
	...(await importOriginal()),
	useRoute: () => route,
	useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));

import api from "@/api/client";
import ConnectionDetail from "./ConnectionDetail.vue";

// The real tabs on purpose: the access level lives in ToolsTab and is placed in the side column.
// list_connections row shape: AR assistant_runtime/api/users/mcp_servers.py.
const ROWS = [
	{ server_name: "Google Docs", managed: false, status: "Active", connector: "google", connector_app: "docs", blocked_tools: [] },
	{ server_name: "Stale", managed: false, status: "Token Expired", connector: "google", blocked_tools: [] },
	{ server_name: "Acme", managed: false, status: "Active", blocked_tools: [], endpoint_url: "https://acme.test/mcp" },
];
const CATALOG = [
	{ slug: "google", title: "Google", icon: "https://ar.example/google.svg", apps: [{ app_key: "docs", icon: "https://ar.example/docs.svg" }] },
];
const TOOLS = [
	{ name: "search", description: "Find", read_only: true },
	{ name: "send", description: "Send", read_only: false },
];

const mountDetail = async (server) => {
	const w = mount(ConnectionDetail, {
		props: { server },
		global: { stubs: { RouterLink: { props: ["to"], template: "<a><slot /></a>" }, ConnectWizard: true } },
	});
	await flushPromises();
	return w;
};

describe("ConnectionDetail side column", () => {
	beforeEach(() => {
		setActivePinia(createPinia());
		vi.clearAllMocks();
		route.query = {};
		api.connections.list.mockResolvedValue({ connections: ROWS });
		api.connections.listConnectors.mockResolvedValue({ supported: true, connectors: CATALOG });
		api.connections.test.mockResolvedValue({ success: true, tool_count: 2, tools: ["search", "send"], tool_details: TOOLS });
	});

	it("status, sign-in and access level sit in the right column", async () => {
		const w = await mountDetail("Google Docs");
		const side = w.find('[data-test="side-column"]');
		expect(side.find('[data-test="side-status"]').text()).toContain("Connected");
		expect(side.find('[data-test="side-signin"]').exists()).toBe(true);
		expect(side.find('[data-test="access-card"]').exists()).toBe(true);
		expect(w.find('[data-test="main-column"]').find('[data-test="access-card"]').exists()).toBe(false);
	});

	it("loads the catalog on a direct load so the app's logo is found", async () => {
		const w = await mountDetail("Google Docs");
		expect(api.connections.listConnectors).toHaveBeenCalled();
		expect(w.find('[data-test="detail-header"] [data-test="logo-image"]').attributes("src")).toBe(
			"https://ar.example/docs.svg"
		);
	});

	it("still renders when the catalog fails", async () => {
		api.connections.listConnectors.mockRejectedValue(new Error("down"));
		const w = await mountDetail("Acme");
		expect(w.find('[data-test="detail-header"] [data-test="logo-letter"]').text()).toBe("A");
	});

	it("keeps Sign in again working from the side column", async () => {
		const w = await mountDetail("Stale");
		await w.find('[data-test="signin-reconnect"]').trigger("click");
		expect(w.findComponent({ name: "ConnectWizard" }).props("reauthServerName")).toBe("Stale");
	});

	it("disables a connection from the side column", async () => {
		const w = await mountDetail("Acme");
		await w.find('[data-test="toggle-enabled"]').trigger("click");
		await flushPromises();
		expect(api.connections.setEnabled).toHaveBeenCalledWith("Acme", false);
	});

	it("carries the page's frappe-ui scope", async () => {
		const w = await mountDetail("Acme");
		expect(w.find('[data-test="connection-detail"]').classes()).toContain("fac-fui");
	});
});
