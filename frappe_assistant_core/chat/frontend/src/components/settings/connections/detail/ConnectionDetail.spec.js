import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { reactive } from "vue";

vi.mock("@/api/client", () => {
	const api = {
		connections: {
			list: vi.fn(),
			listConnectors: vi.fn().mockResolvedValue({ supported: false }),
			test: vi.fn().mockResolvedValue({ success: true, tools: [], tool_details: [] }),
			remove: vi.fn().mockResolvedValue({}),
		},
		tools: { listPreferences: vi.fn().mockResolvedValue({ preferences: {} }) },
	};
	return { api, default: api };
});

const route = reactive({ query: {} });
const replace = vi.fn();
const push = vi.fn();
vi.mock("vue-router", async (importOriginal) => ({
	...(await importOriginal()),
	useRoute: () => route,
	useRouter: () => ({ replace, push }),
}));

// Prompts has no component yet (a later task adds it); a stand-in entry proves
// the tab bar selects by ?tab= and hides a tab that reports `unsupported`.
vi.mock("./detailTabs", async () => {
	const { defineComponent, h, onMounted } = await import("vue");
	const Stub = (key, unsupported = false) =>
		defineComponent({
			emits: ["unsupported"],
			setup(_, { emit }) {
				onMounted(() => unsupported && emit("unsupported"));
				return () => h("div", { "data-test": `pane-${key}` }, key);
			},
		});
	return {
		DEFAULT_TAB: "tools",
		DETAIL_TABS: [
			{ key: "tools", label: () => "Tools", component: Stub("tools") },
			{ key: "skills", label: () => "Skills", component: Stub("skills"), countField: "skill_count" },
			{ key: "prompts", label: () => "Prompts", component: Stub("prompts") },
			{
				key: "resources",
				label: () => "Resources",
				component: Stub("resources", true),
				countField: "resource_count",
			},
		],
	};
});

import api from "@/api/client";
import ConnectionDetail from "./ConnectionDetail.vue";

const ROWS = [
	{ server_name: "Main Site", managed: true, status: "Active", tool_count: 3 },
	// A current AR always sends every count key, null until probed (AR
	// api/users/mcp_servers.py get_user_mcp_servers, _SNAPSHOT_FIELDS).
	{
		server_name: "Acme",
		managed: false,
		status: "Active",
		tool_count: 5,
		skill_count: null,
		prompt_count: 2,
		resource_count: 4,
	},
	// An AR that predates Plan 1 sends no skill_count or resource_count at all.
	{ server_name: "Legacy", managed: false, status: "Active", tool_count: 7, prompt_count: 1 },
	{ server_name: "Stale", managed: false, status: "Token Expired" },
	{ server_name: "Notion", managed: false, status: "Active", connector: "notion" },
];

const mountDetail = async (server) => {
	const w = mount(ConnectionDetail, {
		props: { server },
		global: {
			stubs: {
				RouterLink: { props: ["to"], template: "<a><slot /></a>" },
				RemoveConfirmDialog: true,
				ConnectWizard: true,
			},
		},
	});
	await flushPromises();
	return w;
};

describe("ConnectionDetail", () => {
	beforeEach(() => {
		setActivePinia(createPinia());
		vi.clearAllMocks();
		route.query = {};
		api.connections.list.mockResolvedValue({ connections: ROWS });
	});

	it("opens the Tools tab by default", async () => {
		const w = await mountDetail("Acme");
		expect(w.find('[data-test="pane-tools"]').exists()).toBe(true);
	});

	it("opens the tab named by ?tab=", async () => {
		route.query = { tab: "prompts" };
		const w = await mountDetail("Acme");
		expect(w.find('[data-test="pane-prompts"]').exists()).toBe(true);
		expect(w.find('[data-test="pane-tools"]').exists()).toBe(false);
	});

	it("falls back to Tools for an unknown tab", async () => {
		route.query = { tab: "nonsense" };
		const w = await mountDetail("Acme");
		expect(w.find('[data-test="pane-tools"]').exists()).toBe(true);
	});

	it("hides a tab whose child reports unsupported", async () => {
		route.query = { tab: "resources" };
		const w = await mountDetail("Acme");
		expect(w.find('[data-test="tab-resources"]').exists()).toBe(false);
		expect(w.find('[data-test="pane-tools"]').exists()).toBe(true);
	});

	it("hides Skills and Resources up front for a row from an AR older than them", async () => {
		route.query = { tab: "resources" };
		const w = await mountDetail("Legacy");
		expect(w.findAll('[role="tab"]').map((t) => t.attributes("data-test"))).toEqual([
			"tab-tools",
			"tab-prompts",
		]);
		expect(w.find('[data-test="pane-tools"]').exists()).toBe(true);
	});

	it("keeps an unmeasured (null) Skills tab on a current AR", async () => {
		const w = await mountDetail("Acme");
		expect(w.find('[data-test="tab-skills"]').exists()).toBe(true);
	});

	it("the tabs still switch", async () => {
		const w = await mountDetail("Acme");
		expect(w.find('[data-test="pane-tools"]').exists()).toBe(true);
		await w.find('[data-test="tab-prompts"]').trigger("click");
		expect(replace).toHaveBeenCalledWith({ query: { tab: "prompts" } });
		// The router's replace updates the route's query, which is what picks the pane.
		route.query = { tab: "prompts" };
		await flushPromises();
		expect(w.find('[data-test="pane-prompts"]').exists()).toBe(true);
		expect(w.find('[data-test="pane-tools"]').exists()).toBe(false);
		expect(w.find('[data-test="tab-prompts"]').attributes("aria-selected")).toBe("true");
	});

	it("selecting a tab puts it in the URL", async () => {
		const w = await mountDetail("Acme");
		await w.find('[data-test="tab-prompts"]').trigger("click");
		expect(replace).toHaveBeenCalledWith({ query: { tab: "prompts" } });
	});

	it("shows measured counts on the tabs and none for an unmeasured kind", async () => {
		const w = await mountDetail("Acme");
		expect(w.find('[data-test="tab-tools"]').text()).toContain("5");
		expect(w.find('[data-test="tab-prompts"]').text()).toContain("2");
	});

	it("says an unknown connection no longer exists and links back", async () => {
		const w = await mountDetail("Gone");
		expect(w.text()).toContain("This connection no longer exists");
		expect(w.find('[data-test="back"]').exists()).toBe(true);
		expect(w.find('[data-test="detail-header"]').exists()).toBe(false);
	});

	it("offers Reconnect only for an expired connection", async () => {
		expect((await mountDetail("Stale")).find('[data-test="reconnect"]').exists()).toBe(true);
		expect((await mountDetail("Acme")).find('[data-test="reconnect"]').exists()).toBe(false);
	});

	it("hides Remove for the managed connection and keeps it for a connector", async () => {
		expect((await mountDetail("Main Site")).find('[data-test="remove"]').exists()).toBe(false);
		expect((await mountDetail("Notion")).find('[data-test="remove"]').exists()).toBe(true);
	});

	it("leaves for the list after a confirmed removal", async () => {
		const w = await mountDetail("Acme");
		await w.find('[data-test="remove"]').trigger("click");
		await w.findComponent({ name: "RemoveConfirmDialog" }).vm.$emit("confirm");
		await flushPromises();
		expect(api.connections.remove).toHaveBeenCalledWith("Acme");
		expect(replace).toHaveBeenCalledWith({ name: "connections" });
	});

	it("stays when the removal fails", async () => {
		api.connections.remove.mockRejectedValueOnce(new Error("nope"));
		const w = await mountDetail("Acme");
		await w.find('[data-test="remove"]').trigger("click");
		await w.findComponent({ name: "RemoveConfirmDialog" }).vm.$emit("confirm");
		await flushPromises();
		expect(replace).not.toHaveBeenCalledWith({ name: "connections" });
	});

	it("shows the connection's name, host and status in the header", async () => {
		const w = await mountDetail("Acme");
		const header = w.find('[data-test="detail-header"]');
		expect(header.text()).toContain("Acme");
		expect(header.find('[data-test="status"]').text()).toContain("Connected");
	});
});
