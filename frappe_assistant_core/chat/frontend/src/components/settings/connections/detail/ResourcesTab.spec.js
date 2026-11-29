import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";

const push = vi.fn();
vi.mock("vue-router", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/api/client", () => {
	const api = { connections: { listResources: vi.fn() } };
	return { api, default: api };
});

import api from "@/api/client";
import ResourcesTab from "./ResourcesTab.vue";

const RESOURCES = [
	{ uri: "notion://pages/plan", name: "Plan", mimeType: "text/markdown", size: 2048 },
	{ uri: "notion://pages/roadmap-2026" },
];

const mountTab = (connection = { server_name: "Notion", status: "Active" }) =>
	mount(ResourcesTab, { props: { connection } });

describe("ResourcesTab", () => {
	beforeEach(() => {
		vi.useFakeTimers();
		push.mockReset();
		api.connections.listResources.mockReset();
		api.connections.listResources.mockResolvedValue({ supported: true, resources: RESOURCES, next_cursor: null });
	});
	afterEach(() => vi.useRealTimers());

	it("lists name, mime type and size, and falls back to the URI's last segment", async () => {
		const w = mountTab();
		await flushPromises();
		const rows = w.findAll('[data-test="resource-row"]');
		expect(rows).toHaveLength(2);
		expect(rows[0].text()).toContain("Plan");
		expect(rows[0].text()).toContain("text/markdown");
		expect(rows[0].text()).toContain("2.0 KB");
		expect(rows[1].find('[data-test="resource-name"]').text()).toBe("roadmap-2026");
		expect(rows[1].find('[data-test="resource-meta"]').text()).toBe("");
	});

	it("debounces typing 300 ms, then searches from the first page", async () => {
		const w = mountTab();
		await flushPromises();
		api.connections.listResources.mockClear();
		const input = w.find('[data-test="search"]');
		await input.setValue("pl");
		await input.setValue("plan");
		await vi.advanceTimersByTimeAsync(299);
		expect(api.connections.listResources).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(1);
		expect(api.connections.listResources).toHaveBeenCalledTimes(1);
		expect(api.connections.listResources).toHaveBeenCalledWith("Notion", { cursor: null, query: "plan" });
	});

	it("Load more passes next_cursor and appends", async () => {
		api.connections.listResources
			.mockResolvedValueOnce({ supported: true, resources: [RESOURCES[0]], next_cursor: "c2" })
			.mockResolvedValueOnce({ supported: true, resources: [RESOURCES[1]], next_cursor: null });
		const w = mountTab();
		await flushPromises();
		await w.find('[data-test="load-more"]').trigger("click");
		await flushPromises();
		expect(api.connections.listResources).toHaveBeenLastCalledWith("Notion", { cursor: "c2", query: null });
		expect(w.findAll('[data-test="resource-row"]')).toHaveLength(2);
		expect(w.find('[data-test="load-more"]').exists()).toBe(false);
	});

	it("a search resets the cursor and replaces the list", async () => {
		api.connections.listResources
			.mockResolvedValueOnce({ supported: true, resources: [RESOURCES[0]], next_cursor: "c2" })
			.mockResolvedValueOnce({ supported: true, resources: [RESOURCES[1]], next_cursor: null });
		const w = mountTab();
		await flushPromises();
		await w.find('[data-test="search"]').setValue("road");
		await vi.advanceTimersByTimeAsync(300);
		await flushPromises();
		expect(api.connections.listResources).toHaveBeenLastCalledWith("Notion", { cursor: null, query: "road" });
		expect(w.findAll('[data-test="resource-row"]')).toHaveLength(1);
		expect(w.text()).toContain("roadmap-2026");
	});

	it("ignores a slower earlier response that lands after a newer search", async () => {
		let releaseSlow;
		api.connections.listResources
			.mockResolvedValueOnce({ supported: true, resources: [], next_cursor: null })
			.mockReturnValueOnce(new Promise((r) => (releaseSlow = r)))
			.mockResolvedValueOnce({ supported: true, resources: [RESOURCES[1]], next_cursor: null });
		const w = mountTab();
		await flushPromises();
		const input = w.find('[data-test="search"]');
		await input.setValue("a");
		await vi.advanceTimersByTimeAsync(300);
		await input.setValue("ab");
		await vi.advanceTimersByTimeAsync(300);
		await flushPromises();
		releaseSlow({ supported: true, resources: [RESOURCES[0]], next_cursor: "stale" });
		await flushPromises();
		expect(w.findAll('[data-test="resource-row"]')).toHaveLength(1);
		expect(w.text()).toContain("roadmap-2026");
		expect(w.text()).not.toContain("Plan");
		expect(w.find('[data-test="load-more"]').exists()).toBe(false);
	});

	it("emits unsupported when AR cannot list resources", async () => {
		api.connections.listResources.mockResolvedValue({ supported: false });
		const w = mountTab();
		await flushPromises();
		expect(w.emitted("unsupported")).toHaveLength(1);
	});

	it("Attach in a new chat pushes the attach query", async () => {
		const w = mountTab();
		await flushPromises();
		await w.findAll('[data-test="attach"]')[0].trigger("click");
		expect(push).toHaveBeenCalledWith({
			path: "/",
			query: { attach_server: "Notion", attach_uri: "notion://pages/plan", attach_name: "Plan" },
		});
	});

	it("attaches a nameless resource under its URI's last segment", async () => {
		const w = mountTab();
		await flushPromises();
		await w.findAll('[data-test="attach"]')[1].trigger("click");
		expect(push).toHaveBeenCalledWith({
			path: "/",
			query: { attach_server: "Notion", attach_uri: "notion://pages/roadmap-2026", attach_name: "roadmap-2026" },
		});
	});

	it("Load more is unavailable while a new search is pending", async () => {
		api.connections.listResources.mockResolvedValue({ supported: true, resources: [RESOURCES[0]], next_cursor: "c2" });
		const w = mountTab();
		await flushPromises();
		await w.find('[data-test="search"]').setValue("x");
		expect(w.find('[data-test="load-more"]').exists()).toBe(false);
	});

	it("a failed search clears the previous rows and shows the failure", async () => {
		const w = mountTab();
		await flushPromises();
		api.connections.listResources.mockRejectedValueOnce(new Error("boom"));
		await w.find('[data-test="search"]').setValue("x");
		await vi.advanceTimersByTimeAsync(300);
		await flushPromises();
		expect(w.findAll('[data-test="resource-row"]')).toHaveLength(0);
		expect(w.find('[data-test="error"]').text()).toContain("Couldn't load resources");
	});

	it("offers Reconnect, without calling AR, when access has expired", async () => {
		const w = mountTab({ server_name: "Notion", status: "Token Expired" });
		await flushPromises();
		expect(api.connections.listResources).not.toHaveBeenCalled();
		await w.find('[data-test="reauth-reconnect"]').trigger("click");
		expect(w.emitted("reconnect")[0]).toEqual(["Notion"]);
	});

	it("shows a failure with Retry, never the empty message", async () => {
		api.connections.listResources.mockRejectedValueOnce(new Error("boom"));
		const w = mountTab();
		await flushPromises();
		expect(w.find('[data-test="error"]').text()).toContain("boom");
		expect(w.find('[data-test="empty"]').exists()).toBe(false);
		await w.find('[data-test="retry"]').trigger("click");
		await flushPromises();
		expect(w.findAll('[data-test="resource-row"]')).toHaveLength(2);
	});

	it("shows AR's in-band failure with Reconnect instead of 'offers no resources'", async () => {
		// FAC's list_connection_resources proxy shape for AR's 200 OAuth failure (AR api/resources.py:174).
		api.connections.listResources.mockResolvedValue({
			supported: true,
			resources: [],
			next_cursor: null,
			error: "Refresh token expired",
			action_required: true,
		});
		const w = mountTab();
		await flushPromises();
		expect(w.find('[data-test="empty"]').exists()).toBe(false);
		expect(w.find('[data-test="error"]').text()).toContain("Refresh token expired");
		await w.find('[data-test="error-reconnect"]').trigger("click");
		expect(w.emitted("reconnect")).toEqual([["Notion"]]);
	});

	it("offers Retry for a server failure that reconnecting does not fix", async () => {
		// A per-server failure from AR's errors[] (AR api/resources.py:155-163) via the proxy.
		api.connections.listResources.mockResolvedValue({
			supported: true,
			resources: [],
			next_cursor: null,
			error: "Connection refused",
			action_required: false,
		});
		const w = mountTab();
		await flushPromises();
		expect(w.find('[data-test="retry"]').exists()).toBe(true);
		expect(w.find('[data-test="error-reconnect"]').exists()).toBe(false);
	});
});
