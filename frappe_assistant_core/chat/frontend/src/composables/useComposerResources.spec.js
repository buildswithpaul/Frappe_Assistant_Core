import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { defineComponent, ref } from "vue";
import { createMemoryHistory, createRouter } from "vue-router";

vi.mock("@/api/client", () => {
	const api = { connections: { list: vi.fn(), readResource: vi.fn() } };
	return { api, default: api };
});

import { api } from "@/api/client";
import { useConnectionsStore } from "@/stores/connectionsStore";
import { useComposerResources } from "./useComposerResources";

const row = (server_name, extra = {}) => ({
	server_name,
	enabled: 1,
	status: "Active",
	managed: 0,
	resource_count: null,
	...extra,
});

function mountGlue({ withRouter = true } = {}) {
	const plusOpen = ref(false);
	const addFiles = vi.fn();
	let glue;
	const router = createRouter({
		history: createMemoryHistory(),
		routes: [
			{ path: "/", component: { render: () => null } },
			{ path: "/settings/connections", name: "SettingsConnections", component: { render: () => null } },
			{
				path: "/settings/connections/:server",
				name: "SettingsConnection",
				component: { render: () => null },
			},
		],
	});
	mount(
		defineComponent({
			setup() {
				glue = useComposerResources({ addFiles, plusOpen });
				return () => null;
			},
		}),
		{ global: { plugins: withRouter ? [router] : [] } }
	);
	return { glue, plusOpen, addFiles, router };
}

describe("useComposerResources", () => {
	beforeEach(() => {
		setActivePinia(createPinia());
		vi.clearAllMocks();
	});

	it("loads connections when the + menu opens and lists servers with resources", async () => {
		const store = useConnectionsStore();
		store.load = vi.fn();
		const { glue, plusOpen } = mountGlue();
		expect(store.load).not.toHaveBeenCalled();
		plusOpen.value = true;
		await flushPromises();
		expect(store.load).toHaveBeenCalledTimes(1);

		store.connections = [row("Notion"), row("Empty", { resource_count: 0 }), row("Off", { enabled: 0 })];
		expect(glue.resourceServers.value).toEqual(["Notion"]);
	});

	it("invites a connection only once loaded and with no external server", () => {
		const store = useConnectionsStore();
		const { glue } = mountGlue();
		expect(glue.showConnectHint.value).toBe(false);
		store.loaded = true;
		expect(glue.showConnectHint.value).toBe(true);
		store.connections = [row("Notion")];
		expect(glue.showConnectHint.value).toBe(false);
	});

	it("opens the picker for a server and closes the + menu", () => {
		const { glue, plusOpen } = mountGlue();
		plusOpen.value = true;
		glue.openPicker("Notion");
		expect(glue.pickerServer.value).toBe("Notion");
		expect(plusOpen.value).toBe(false);
	});

	it("attaches the picked resource through addFiles and closes the picker", async () => {
		api.connections.readResource.mockResolvedValue({
			supported: true,
			text: "# Hi",
			file_name: "Plan.md",
			mime_type: "text/markdown",
		});
		const { glue, addFiles } = mountGlue();
		glue.openPicker("Notion");
		await glue.pickResource({ server: "Notion", uri: "n://p/1", name: "Plan" });
		expect(glue.pickerServer.value).toBe(null);
		expect(api.connections.readResource).toHaveBeenCalledWith("Notion", "n://p/1", "Plan");
		expect(addFiles).toHaveBeenCalledTimes(1);
	});

	it("shows the resource as attaching while it is read and ignores a second pick of it", async () => {
		let finish;
		api.connections.readResource.mockReturnValue(new Promise((r) => (finish = r)));
		const { glue, addFiles } = mountGlue();
		glue.openPicker("Notion");
		const first = glue.pickResource({ server: "Notion", uri: "n://p/1", name: "Plan" });
		expect(glue.attachingUris.value).toEqual(["n://p/1"]);
		expect(glue.pickerServer.value).toBe("Notion");

		expect(await glue.pickResource({ server: "Notion", uri: "n://p/1", name: "Plan" })).toBe(false);
		expect(api.connections.readResource).toHaveBeenCalledTimes(1);

		finish({ supported: true, text: "# Hi", file_name: "Plan.md", mime_type: "text/markdown" });
		await first;
		expect(glue.attachingUris.value).toEqual([]);
		expect(addFiles).toHaveBeenCalledTimes(1);
	});

	it("keeps the picker open after a refusal so another resource can be picked", async () => {
		api.connections.readResource.mockResolvedValue({ supported: true, refused: "Too large" });
		const { glue, addFiles } = mountGlue();
		glue.openPicker("Notion");
		expect(await glue.pickResource({ server: "Notion", uri: "n://p/1", name: "Plan" })).toBe(false);
		expect(glue.pickerServer.value).toBe("Notion");
		expect(glue.attachingUris.value).toEqual([]);
		expect(addFiles).not.toHaveBeenCalled();
	});

	it("goes to Connections settings from the hint", async () => {
		const { glue, plusOpen, router } = mountGlue();
		plusOpen.value = true;
		glue.openConnections();
		await flushPromises();
		expect(plusOpen.value).toBe(false);
		expect(router.currentRoute.value.path).toBe("/settings/connections");
	});

	it("goes to the connection's detail view from the picker's Reconnect", async () => {
		const { glue, router } = mountGlue();
		glue.openPicker("Notion");
		glue.openConnections("Notion");
		await flushPromises();
		expect(glue.pickerServer.value).toBe(null);
		expect(router.currentRoute.value.path).toBe("/settings/connections/Notion");
	});
});
