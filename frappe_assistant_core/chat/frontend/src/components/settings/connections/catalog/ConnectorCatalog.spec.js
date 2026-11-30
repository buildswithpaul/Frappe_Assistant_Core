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

// Shapes from AR's catalog._listing (assistant_runtime agent/connectors/catalog.py:75-91)
// as FAC's list_connectors proxy returns them (chat/api/connectors.py:32), icon made absolute.
const app = (app_key, state = "available") => ({
	app_key,
	app_name: app_key,
	description: null,
	permissions: [],
	selected_by_default: false,
	state,
});
const connector = (slug, extra = {}) => ({
	slug,
	title: slug,
	publisher: "",
	short_description: "",
	icon: null,
	plan_allowed: true,
	plan_reason: "",
	category: "Productivity",
	apps: [app("a")],
	...extra,
});

const mountCatalog = (props = {}) =>
	mount(ConnectorCatalog, { props, global: { stubs: { ConnectorDrawer: true } } });

const tiles = (w) => w.findAll('[data-test="connector-tile"]');

describe("ConnectorCatalog", () => {
	beforeEach(() => {
		setActivePinia(createPinia());
		list.mockReset().mockResolvedValue({ connections: [] });
		listConnectors.mockReset();
	});

	it("shows a state line for connected and locked tiles, and none to connect", async () => {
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
		const [fresh, partial, full, pro] = tiles(w);

		expect(fresh.find('[data-test="tile-state"]').exists()).toBe(false);
		expect(fresh.find('[data-test="release-badge"]').text()).toBe("Preview");
		expect(partial.find('[data-test="tile-state"]').text()).toBe("Connected · 2 apps");
		expect(full.find('[data-test="tile-state"]').text()).toBe("Connected · 1 app");

		expect(pro.find('[data-test="tile-state"]').text()).toBe("Available on Pro");
		// Focusable, so the plan line is reachable; announced as unavailable.
		expect(pro.attributes("aria-disabled")).toBe("true");
		expect(pro.attributes("disabled")).toBeUndefined();
		await pro.trigger("click");
		expect(w.findComponent({ name: "ConnectorDrawer" }).exists()).toBe(false);
	});

	it("renders an AR without icons or app text as letter avatars, without errors", async () => {
		// An AR before descriptions, permissions and seeded logos: no `icon`, and apps
		// carry only key, name, default and state (catalog.py before Task 1).
		const bare = {
			slug: "notion",
			title: "Notion",
			plan_allowed: true,
			plan_reason: "",
			apps: [{ app_key: "notion", app_name: "Notion", selected_by_default: true, state: "available" }],
		};
		listConnectors.mockResolvedValue({ supported: true, connectors: [bare] });
		const w = mountCatalog();
		await flushPromises();
		const [tile] = tiles(w);
		expect(tile.find('[data-test="logo-letter"]').text()).toBe("N");
		expect(tile.find("img").exists()).toBe(false);
		expect(tile.find('[data-test="tile-summary"]').exists()).toBe(false);
	});

	it("shows the logo on its plate, and a letter when it fails to load", async () => {
		listConnectors.mockResolvedValue({
			supported: true,
			connectors: [connector("github", { title: "GitHub", icon: "https://ar.example/files/github.svg" })],
		});
		const w = mountCatalog();
		await flushPromises();
		const img = w.find('[data-test="logo-image"]');
		expect(img.attributes("src")).toBe("https://ar.example/files/github.svg");
		await img.trigger("error");
		expect(w.find('[data-test="logo-letter"]').text()).toBe("G");
	});

	it("always offers search, and category chips only past eight connectors", async () => {
		const eight = Array.from({ length: 8 }, (_, i) => connector(`c${i}`));
		listConnectors.mockResolvedValue({ supported: true, connectors: eight });
		let w = mountCatalog();
		await flushPromises();
		expect(w.find('[data-test="catalog-search"]').exists()).toBe(true);
		expect(w.find('[data-test="catalog-chips"]').exists()).toBe(false);

		listConnectors.mockResolvedValue({
			supported: true,
			connectors: [...eight, connector("github", { category: "Developer", publisher: "GitHub, Inc." })],
		});
		w = mountCatalog();
		await flushPromises();
		expect(w.find('[data-test="catalog-chips"]').exists()).toBe(true);
		await w.find('[data-test="catalog-search"]').setValue("github, inc");
		expect(tiles(w)).toHaveLength(1);
	});

	it("says nothing matches, and keeps the Custom URL tile last", async () => {
		listConnectors.mockResolvedValue({
			supported: true,
			connectors: [connector("notion", { short_description: "Pages and databases" }), connector("linear")],
		});
		const w = mountCatalog();
		await flushPromises();
		await w.find('[data-test="catalog-search"]').setValue("databases");
		expect(tiles(w)).toHaveLength(1);
		expect(w.find(".connector-catalog__empty").exists()).toBe(false);

		await w.find('[data-test="catalog-search"]').setValue("salesforce");
		expect(tiles(w)).toHaveLength(0);
		expect(w.find(".connector-catalog__empty").text()).toBe("No apps match.");
		const grid = w.find('[data-test="catalog-grid"]');
		expect(grid.element.lastElementChild).toBe(w.find('[data-test="custom-url-tile"]').element);
	});

	it("keeps the Custom URL tile last under every category chip and search (Ruling U10)", async () => {
		const eight = Array.from({ length: 8 }, (_, i) => connector(`c${i}`));
		listConnectors.mockResolvedValue({
			supported: true,
			connectors: [...eight, connector("github", { category: "Developer" })],
		});
		const w = mountCatalog();
		await flushPromises();
		const customIsLast = () =>
			w.find('[data-test="catalog-grid"]').element.lastElementChild ===
			w.find('[data-test="custom-url-tile"]').element;
		const chips = w.findAll('[data-test="catalog-chips"] button');
		expect(chips.map((chip) => chip.text())).toEqual(["All", "Developer", "Productivity"]);
		for (const chip of chips) {
			await chip.trigger("click");
			expect(customIsLast()).toBe(true);
			await w.find('[data-test="catalog-search"]').setValue("nothing like this");
			expect(tiles(w)).toHaveLength(0);
			expect(customIsLast()).toBe(true);
			await w.find('[data-test="catalog-search"]').setValue("");
		}
	});

	it("ends the grid with a Custom URL tile that asks for the wizard", async () => {
		listConnectors.mockResolvedValue({ supported: true, connectors: [connector("notion")] });
		const w = mountCatalog();
		await flushPromises();
		const grid = w.find('[data-test="catalog-grid"]');
		const custom = w.find('[data-test="custom-url-tile"]');
		expect(grid.element.lastElementChild).toBe(custom.element);
		expect(custom.text()).toContain("Custom URL");
		expect(custom.text()).toContain("Any MCP server");
		await custom.trigger("click");
		expect(w.emitted("custom")).toHaveLength(1);
	});

	it("opens the drawer for the tile the user chose", async () => {
		listConnectors.mockResolvedValue({ supported: true, connectors: [connector("notion")] });
		const w = mountCatalog();
		await flushPromises();
		await tiles(w)[0].trigger("click");
		const drawer = w.findComponent({ name: "ConnectorDrawer" });
		expect(drawer.props("connector").slug).toBe("notion");
		expect(drawer.props("handle")).toBe("");
	});

	it("gives focus back to the tile that opened the drawer when it closes", async () => {
		listConnectors.mockResolvedValue({ supported: true, connectors: [connector("notion"), connector("linear")] });
		const w = mount(ConnectorCatalog, { attachTo: document.body, global: { stubs: { ConnectorDrawer: true } } });
		await flushPromises();
		const linear = tiles(w)[1];
		await linear.trigger("click");
		w.findComponent({ name: "ConnectorDrawer" }).vm.$emit("close");
		await flushPromises();
		expect(w.findComponent({ name: "ConnectorDrawer" }).exists()).toBe(false);
		expect(document.activeElement).toBe(linear.element);
		w.unmount();
	});

	it("reopens the drawer at review for a resumed connector sign-in", async () => {
		listConnectors.mockResolvedValue({ supported: true, connectors: [connector("google-workspace")] });
		const w = mountCatalog({ resumeHandle: "h-1", resumeConnector: "google-workspace" });
		await flushPromises();
		const drawer = w.findComponent({ name: "ConnectorDrawer" });
		expect(drawer.props("handle")).toBe("h-1");
		expect(drawer.props("connector").slug).toBe("google-workspace");
	});

	it("after an addition closes the drawer, reloads connections and the catalog once", async () => {
		listConnectors.mockResolvedValue({ supported: true, connectors: [connector("notion")] });
		// ConnectionsSettings loads the store on mount, before any addition can happen.
		await useConnectionsStore().load();
		const w = mountCatalog();
		await flushPromises();
		await tiles(w)[0].trigger("click");
		list.mockClear().mockResolvedValue({ connections: [{ server_name: "Notion" }] });
		listConnectors.mockClear();
		w.findComponent({ name: "ConnectorDrawer" }).vm.$emit("added", ["Notion"]);
		await flushPromises();
		expect(w.findComponent({ name: "ConnectorDrawer" }).exists()).toBe(false);
		expect(list).toHaveBeenCalledTimes(1);
		expect(listConnectors).toHaveBeenCalledTimes(1);
		expect(w.emitted("added")[0]).toEqual([["Notion"]]);
	});
});
