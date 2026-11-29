import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";

vi.mock("@/api/client", () => {
	const api = { connections: { listResources: vi.fn() } };
	return { api, default: api };
});

import api from "@/api/client";
import { SEARCH_DEBOUNCE_MS } from "@/composables/useResourceAttach";
import ResourcePicker from "./ResourcePicker.vue";

const page = (resources, next_cursor = null) => ({ supported: true, resources, next_cursor });
const PLAN = { uri: "notion://pages/plan", name: "Plan" };
const ROADMAP = { uri: "notion://pages/roadmap" };

async function mountPicker(server = "Notion", props = {}) {
	const wrapper = mount(ResourcePicker, { props: { server, ...props }, attachTo: document.body });
	await flushPromises();
	return wrapper;
}

let wrapper;
afterEach(() => {
	wrapper?.unmount();
	vi.useRealTimers();
});

describe("ResourcePicker", () => {
	beforeEach(() => api.connections.listResources.mockReset());

	it("lists the server's first page by display name", async () => {
		api.connections.listResources.mockResolvedValue(page([PLAN, ROADMAP]));
		wrapper = await mountPicker();
		expect(api.connections.listResources).toHaveBeenCalledWith("Notion", { cursor: null, query: null });
		expect(wrapper.text()).toContain("Attach from Notion");
		expect(wrapper.findAll("[data-test=resource-option]").map((o) => o.text())).toEqual([
			expect.stringContaining("Plan"),
			expect.stringContaining("roadmap"),
		]);
	});

	it("emits the picked resource with its server and name", async () => {
		api.connections.listResources.mockResolvedValue(page([PLAN, ROADMAP]));
		wrapper = await mountPicker();
		await wrapper.findAll("[data-test=resource-option]")[1].trigger("click");
		expect(wrapper.emitted("pick")).toEqual([
			[{ server: "Notion", uri: "notion://pages/roadmap", name: "roadmap" }],
		]);
	});

	it("picks with the keyboard: arrows move, Enter picks", async () => {
		api.connections.listResources.mockResolvedValue(page([PLAN, ROADMAP]));
		wrapper = await mountPicker();
		const search = wrapper.find("[data-test=resource-search]");
		await search.trigger("keydown", { key: "ArrowDown" });
		await search.trigger("keydown", { key: "Enter" });
		expect(wrapper.emitted("pick")[0][0].uri).toBe("notion://pages/roadmap");
	});

	it("marks a resource being attached and does not pick it again", async () => {
		api.connections.listResources.mockResolvedValue(page([PLAN, ROADMAP]));
		wrapper = await mountPicker("Notion", { attachingUris: [PLAN.uri] });
		const [plan, roadmap] = wrapper.findAll("[data-test=resource-option]");
		expect(plan.find("[data-test=attaching]").text()).toBe("Attaching…");
		expect(plan.attributes("aria-disabled")).toBe("true");
		expect(roadmap.find("[data-test=attaching]").exists()).toBe(false);
		await plan.trigger("click");
		expect(wrapper.emitted("pick")).toBeUndefined();
	});

	it("closes on Escape", async () => {
		api.connections.listResources.mockResolvedValue(page([PLAN]));
		wrapper = await mountPicker();
		await wrapper.find("[data-test=resource-search]").trigger("keydown", { key: "Escape" });
		expect(wrapper.emitted("close")).toHaveLength(1);
		expect(wrapper.emitted("pick")).toBeUndefined();
	});

	it("searches through the server after the debounce", async () => {
		api.connections.listResources.mockResolvedValue(page([PLAN]));
		wrapper = await mountPicker();
		vi.useFakeTimers();
		await wrapper.find("[data-test=resource-search]").setValue("road");
		vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
		expect(api.connections.listResources).toHaveBeenLastCalledWith("Notion", { cursor: null, query: "road" });
	});

	it("loads the next page on Load more", async () => {
		api.connections.listResources
			.mockResolvedValueOnce(page([PLAN], "c2"))
			.mockResolvedValueOnce(page([ROADMAP]));
		wrapper = await mountPicker();
		await wrapper.find("[data-test=load-more]").trigger("click");
		await flushPromises();
		expect(api.connections.listResources).toHaveBeenLastCalledWith("Notion", { cursor: "c2", query: null });
		expect(wrapper.findAll("[data-test=resource-option]")).toHaveLength(2);
		expect(wrapper.find("[data-test=load-more]").exists()).toBe(false);
	});

	it("says so when the server offers no resources", async () => {
		api.connections.listResources.mockResolvedValue(page([]));
		wrapper = await mountPicker();
		expect(wrapper.find("[data-test=empty]").text()).toBe("Notion offers no resources.");
	});

	it("says so when the connection cannot list resources", async () => {
		// An AR without the resources endpoint answers {supported: false} through the proxy.
		api.connections.listResources.mockResolvedValue({ supported: false });
		wrapper = await mountPicker();
		expect(wrapper.find("[data-test=unsupported]").exists()).toBe(true);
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
		wrapper = await mountPicker();
		expect(wrapper.find("[data-test=empty]").exists()).toBe(false);
		expect(wrapper.find("[data-test=error]").text()).toContain("Refresh token expired");
		await wrapper.find("[data-test=reconnect]").trigger("click");
		expect(wrapper.emitted("reconnect")).toEqual([["Notion"]]);
	});
});
