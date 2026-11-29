import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";

vi.mock("@/api/client", () => {
	const api = {
		connections: {
			list: vi.fn().mockResolvedValue({ connections: [] }),
			test: vi.fn(),
			setToolVisibility: vi.fn().mockResolvedValue({}),
		},
		tools: {
			listPreferences: vi.fn().mockResolvedValue({ preferences: {} }),
			setPreference: vi.fn().mockResolvedValue({}),
		},
	};
	return { api, default: api };
});

import api from "@/api/client";
import ToolsTab from "./ToolsTab.vue";

const CONNECTION = { server_name: "Acme", slug: "acme", status: "Active", blocked_tools: [] };

const probe = (tool_details) => ({
	success: true,
	tools: tool_details.map((t) => t.name),
	tool_details,
});

const mountTab = async (connection = CONNECTION) => {
	const w = mount(ToolsTab, { props: { connection } });
	await flushPromises();
	return w;
};

describe("ToolsTab", () => {
	beforeEach(() => {
		setActivePinia(createPinia());
		vi.clearAllMocks();
	});

	it("badges a background tool and says the server supports background tasks", async () => {
		api.connections.test.mockResolvedValue(
			probe([
				{ name: "sync", read_only: false, execution: { taskSupport: "optional" } },
				{ name: "now", read_only: false },
			])
		);
		const w = await mountTab();
		expect(w.findAll('[data-test="background-badge"]')).toHaveLength(1);
		expect(w.find('[data-test="background-badge"]').text()).toBe("Runs in background");
		expect(w.find('[data-test="background-hint"]').text()).toBe("Supports background tasks");
	});

	it("shows neither when no tool supports background tasks", async () => {
		api.connections.test.mockResolvedValue(probe([{ name: "now", read_only: false }]));
		const w = await mountTab();
		expect(w.text()).not.toContain("Runs in background");
		expect(w.text()).not.toContain("Supports background tasks");
	});

	it("offers Reconnect, not an error, when the probe says the access expired", async () => {
		// AR flips the row to Token Expired only after a probe fails to refresh, so
		// the row can still read Active when the tab mounts.
		api.connections.test.mockResolvedValue({ success: false, needs_reauth: true });
		const w = await mountTab();
		expect(w.find('[data-test="reauth-prompt"]').exists()).toBe(true);
		expect(w.find('[data-test="error"]').exists()).toBe(false);
		await w.find('[data-test="reauth-reconnect"]').trigger("click");
		expect(w.emitted("reconnect")[0]).toEqual(["Acme"]);
	});

	it("skips the probe when AR has already marked the connection expired", async () => {
		const w = await mountTab({ ...CONNECTION, status: "Token Expired" });
		expect(api.connections.test).not.toHaveBeenCalled();
		expect(w.find('[data-test="reauth-prompt"]').exists()).toBe(true);
	});

	it("re-probes when the status moves from Token Expired to Active", async () => {
		// The wizard closes before the store reload lands, so the tab first sees
		// the stale expired row and only later the refreshed Active one.
		api.connections.test.mockResolvedValue(probe([{ name: "now", read_only: false }]));
		const w = await mountTab({ ...CONNECTION, status: "Token Expired" });
		expect(api.connections.test).not.toHaveBeenCalled();
		await w.setProps({ connection: { ...CONNECTION, status: "Active" } });
		await flushPromises();
		expect(api.connections.test).toHaveBeenCalledTimes(1);
		expect(w.find('[data-test="reauth-prompt"]').exists()).toBe(false);
		expect(w.find('[data-test="tool-row"]').exists()).toBe(true);
	});

	it("keeps the reconnect prompt when refreshing the list fails", async () => {
		api.connections.test.mockResolvedValue({ success: false, needs_reauth: true });
		api.connections.list.mockRejectedValue(new Error("down"));
		const w = await mountTab();
		expect(w.find('[data-test="reauth-prompt"]').exists()).toBe(true);
		expect(w.find('[data-test="error"]').exists()).toBe(false);
	});

	it("shows a plain error for any other failed probe", async () => {
		api.connections.test.mockResolvedValue({ success: false, error: "boom" });
		const w = await mountTab();
		expect(w.find('[data-test="error"]').text()).toBe("boom");
	});

	it("saves visibility first, then preferences, and emits saved", async () => {
		api.connections.test.mockResolvedValue(
			probe([
				{ name: "search", read_only: true },
				{ name: "send", read_only: false },
			])
		);
		const order = [];
		api.connections.setToolVisibility.mockImplementation(async () => order.push("visibility"));
		api.tools.setPreference.mockImplementation(async () => order.push("preference"));
		const w = await mountTab();
		const send = w.findAll('[data-test="tool-row"]').find((r) => r.text().includes("send"));
		await send.find('[data-test="choice-always"]').trigger("click");
		await w.find('[data-test="save"]').trigger("click");
		await flushPromises();
		expect(order).toEqual(["visibility", "preference"]);
		expect(api.connections.setToolVisibility).toHaveBeenCalledWith("Acme", []);
		expect(api.tools.setPreference).toHaveBeenCalledWith("acme_send", "always_allow");
		expect(w.emitted("saved")).toHaveLength(1);
	});
});
