import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";

vi.mock("@/api/client", () => {
	const api = {
		connections: { list: vi.fn(), listConnectors: vi.fn().mockResolvedValue({ supported: false }) },
		tools: { listPreferences: vi.fn().mockResolvedValue({ preferences: {} }) },
	};
	return { api, default: api };
});
vi.mock("vue-router", async (importOriginal) => ({
	...(await importOriginal()),
	useRoute: () => ({ query: {} }),
	useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));
vi.mock("./detailTabs", () => ({ DEFAULT_TAB: "tools", DETAIL_TABS: [] }));

// Production: a connector group's remove-all sets busy to the array of its rows' names.
vi.mock("../useConnectionsPage", async (importOriginal) => {
	const { useConnectionsPage } = await importOriginal();
	return {
		useConnectionsPage: () => {
			const page = useConnectionsPage();
			page.busy.value = ["Gmail", "Drive"];
			return page;
		},
	};
});

import api from "@/api/client";
import ConnectionDetail from "./ConnectionDetail.vue";

const ROWS = [
	{ server_name: "Gmail", managed: false, status: "Token Expired", connector: "google-workspace" },
	{ server_name: "Other", managed: false, status: "Token Expired" },
];

const mountDetail = async (server) => {
	const w = mount(ConnectionDetail, {
		props: { server },
		global: {
			stubs: { RouterLink: { template: "<a><slot /></a>" }, RemoveConfirmDialog: true, ConnectWizard: true },
		},
	});
	await flushPromises();
	return w;
};

describe("ConnectionDetail busy state", () => {
	beforeEach(() => {
		setActivePinia(createPinia());
		api.connections.list.mockResolvedValue({ connections: ROWS });
	});

	it("disables the header while its row is in a busy array", async () => {
		const w = await mountDetail("Gmail");
		expect(w.findComponent({ name: "DetailHeader" }).props("busy")).toBe(true);
	});

	it("leaves the header live for a row outside it", async () => {
		const w = await mountDetail("Other");
		expect(w.findComponent({ name: "DetailHeader" }).props("busy")).toBe(false);
	});
});
