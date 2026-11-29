import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";

const listConnectors = vi.fn();
const list = vi.fn();

vi.mock("@/api/client", () => {
	const api = {
		connections: {
			list: (...a) => list(...a),
			listConnectors: (...a) => listConnectors(...a),
			beginConnectorConnect: vi.fn(),
			getConnectSession: vi.fn(),
			commitConnect: vi.fn(),
			abandonConnect: vi.fn(),
		},
	};
	return { api, default: api };
});

import { useConnectionsStore } from "@/stores/connectionsStore";
import ConnectorCatalog from "./ConnectorCatalog.vue";

const app = (app_key, state = "available") => ({ app_key, app_name: app_key, state });
const connector = (slug, extra = {}) => ({
	slug,
	title: slug,
	plan_allowed: true,
	plan_reason: "",
	category: "Productivity",
	apps: [app("a")],
	...extra,
});

const mountCatalog = (props = {}) =>
	mount(ConnectorCatalog, { props, global: { stubs: { ConnectorSheet: true } } });

const cards = (w) => w.findAll('[data-test="connector-card"]');

describe("ConnectorCatalog", () => {
	beforeEach(() => {
		setActivePinia(createPinia());
		list.mockReset().mockResolvedValue({ connections: [] });
		listConnectors.mockReset();
	});

	it("hides the section entirely on an AR without the catalog", async () => {
		listConnectors.mockResolvedValue({ supported: false, connectors: [] });
		const w = mountCatalog();
		await flushPromises();
		expect(w.find('[data-test="catalog"]').exists()).toBe(false);
	});

	it("shows Connect, Connected with Add more apps, Locked and Preview", async () => {
		listConnectors.mockResolvedValue({
			supported: true,
			connectors: [
				connector("fresh", { release_label: "Preview" }),
				connector("partial", { apps: [app("gmail", "connected"), app("drive", "connected"), app("cal")] }),
				connector("full", { apps: [app("gmail", "connected")] }),
				// AR's RuntimeGate payload (assistant_runtime_marketplace runtime_hooks.py, plan tier gate).
				connector("pro", { plan_allowed: false, plan_reason: "required_plan=Pro,current_plan=Team Basic" }),
			],
		});
		const w = mountCatalog();
		await flushPromises();
		const [fresh, partial, full, pro] = cards(w);

		expect(fresh.find('[data-test="connector-action"]').text()).toBe("Connect");
		expect(fresh.find('[data-test="release-badge"]').text()).toBe("Preview");

		expect(partial.find('[data-test="connected-status"]').text()).toBe("Connected · 2 apps");
		expect(partial.find('[data-test="connector-action"]').text()).toBe("Add more apps");

		expect(full.find('[data-test="connected-status"]').text()).toBe("Connected · 1 app");
		expect(full.find('[data-test="connector-action"]').exists()).toBe(false);

		expect(pro.find('[data-test="locked-reason"]').text()).toBe("Available on Pro");
		expect(pro.find('[data-test="connector-action"]').attributes("disabled")).toBeDefined();
	});

	it("shows a letter when the icon is missing or fails to load", async () => {
		listConnectors.mockResolvedValue({
			supported: true,
			connectors: [connector("github", { title: "GitHub", icon: "https://ar.example/files/gh.png" })],
		});
		const w = mountCatalog();
		await flushPromises();
		await w.find('[data-test="connector-icon"]').trigger("error");
		expect(w.find('[data-test="connector-letter"]').text()).toBe("G");
	});

	it("offers search and category chips only past eight connectors", async () => {
		const eight = Array.from({ length: 8 }, (_, i) => connector(`c${i}`));
		listConnectors.mockResolvedValue({ supported: true, connectors: eight });
		let w = mountCatalog();
		await flushPromises();
		expect(w.find('[data-test="catalog-search"]').exists()).toBe(false);

		listConnectors.mockResolvedValue({
			supported: true,
			connectors: [...eight, connector("github", { category: "Developer" })],
		});
		w = mountCatalog();
		await flushPromises();
		expect(w.find('[data-test="catalog-chips"]').exists()).toBe(true);
		await w.find('[data-test="catalog-search"]').setValue("git");
		expect(cards(w)).toHaveLength(1);
	});

	it("opens the sheet for the card the user chose", async () => {
		listConnectors.mockResolvedValue({ supported: true, connectors: [connector("notion")] });
		const w = mountCatalog();
		await flushPromises();
		await w.find('[data-test="connector-action"]').trigger("click");
		const sheet = w.findComponent({ name: "ConnectorSheet" });
		expect(sheet.props("connector").slug).toBe("notion");
		expect(sheet.props("handle")).toBe("");
	});

	it("reopens the sheet at review for a resumed connector sign-in", async () => {
		listConnectors.mockResolvedValue({ supported: true, connectors: [connector("google-workspace")] });
		const w = mountCatalog({ resumeHandle: "h-1", resumeConnector: "google-workspace" });
		await flushPromises();
		const sheet = w.findComponent({ name: "ConnectorSheet" });
		expect(sheet.props("handle")).toBe("h-1");
		expect(sheet.props("connector").slug).toBe("google-workspace");
	});

	it("after an addition closes the sheet, reloads connections and the catalog once", async () => {
		listConnectors.mockResolvedValue({ supported: true, connectors: [connector("notion")] });
		// ConnectionsSettings loads the store on mount, before any addition can happen.
		await useConnectionsStore().load();
		const w = mountCatalog();
		await flushPromises();
		await w.find('[data-test="connector-action"]').trigger("click");
		list.mockClear().mockResolvedValue({ connections: [{ server_name: "Notion" }] });
		listConnectors.mockClear();
		w.findComponent({ name: "ConnectorSheet" }).vm.$emit("added", ["Notion"]);
		await flushPromises();
		expect(w.findComponent({ name: "ConnectorSheet" }).exists()).toBe(false);
		expect(list).toHaveBeenCalledTimes(1);
		expect(listConnectors).toHaveBeenCalledTimes(1);
		expect(w.emitted("added")[0]).toEqual([["Notion"]]);
	});
});
