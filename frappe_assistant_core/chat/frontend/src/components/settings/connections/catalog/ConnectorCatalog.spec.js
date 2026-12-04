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
		},
	};
	return { api, default: api };
});

import { useConnectionsStore } from "@/stores/connectionsStore";
import ConnectorCatalog from "./ConnectorCatalog.vue";

// Shapes from AR's catalog._listing (assistant_runtime agent/connectors/catalog.py) as FAC's
// list_connectors proxy returns them (chat/api/connectors.py), apps carrying Task 1's fields.
const app = (app_key, app_name, extra = {}) => ({
	app_key,
	app_name,
	description: `${app_name} for your team`,
	permissions: [],
	selected_by_default: false,
	state: "available",
	...extra,
});
const connector = (slug, title, apps, extra = {}) => ({
	slug,
	title,
	icon: null,
	category: "Productivity",
	plan_allowed: true,
	plan_reason: "",
	apps,
	...extra,
});
const google = () =>
	connector("google-workspace", "Google Workspace", [
		app("gmail", "Gmail", { category: "Communication", featured: true, sort_order: 1 }),
		app("calendar", "Google Calendar", { category: "Communication", featured: true, sort_order: 2 }),
		app("drive", "Google Drive", { featured: true, sort_order: 3 }),
		app("docs", "Google Docs", { sort_order: 4 }),
	]);
const notion = () => connector("notion", "Notion", [app("notion", "Notion", { description: "Pages and databases" })]);
const github = () => connector("github", "GitHub", [app("github", "GitHub")], { category: "Developer" });
const catalog = (...connectors) => ({ supported: true, connectors });

const mountCatalog = async (props = {}) => {
	const w = mount(ConnectorCatalog, { props });
	await flushPromises();
	return w;
};

const headings = (w) => w.findAll('[data-test="directory-section"] h2').map((h) => h.text());
const cardNames = (scope) => scope.findAll('[data-test="app-card"] h3').map((h) => h.text());
const section = (w, title) =>
	w.findAll('[data-test="directory-section"]').find((s) => s.find("h2").text() === title);
const chips = (w) => w.findAll('[role="tab"]');
const chip = (w, label) => chips(w).find((c) => c.text() === label);
const lastCardIsCustom = (w) => w.findAll("article").at(-1).attributes("data-test") === "custom-url-card";

describe("ConnectorCatalog", () => {
	beforeEach(() => {
		setActivePinia(createPinia());
		list.mockReset().mockResolvedValue({ connections: [] });
		listConnectors.mockReset().mockResolvedValue(catalog(google(), notion(), github()));
	});

	it("renders Featured then categories", async () => {
		const w = await mountCatalog();
		expect(headings(w)).toEqual(["Featured", "Productivity", "Communication", "Developer"]);

		const featured = section(w, "Featured");
		expect(cardNames(featured)).toEqual(["Gmail", "Google Calendar", "Google Drive"]);
		expect(featured.findAll('[data-test="app-card"]').every((card) => card.classes("is-featured"))).toBe(true);
		// A featured app also sits in its category, as an ordinary card. Notion sends no sort_order (0).
		const productivity = section(w, "Productivity");
		expect(cardNames(productivity)).toEqual(["Notion", "Google Drive", "Google Docs"]);
		expect(productivity.findAll('[data-test="app-card"]')[1].classes("is-featured")).toBe(false);
		expect(productivity.find('[data-test="section-count"]').text()).toBe("3 apps");
		expect(section(w, "Developer").find('[data-test="section-count"]').text()).toBe("1 app");
	});

	it("category chips filter and All resets", async () => {
		const w = await mountCatalog();
		expect(chips(w).map((c) => c.text())).toEqual(["All", "Productivity", "Communication", "Developer"]);
		expect(chip(w, "All").attributes("aria-selected")).toBe("true");

		await chip(w, "Developer").trigger("click");
		expect(headings(w)).toEqual(["Developer"]);
		expect(chip(w, "Developer").attributes("aria-selected")).toBe("true");
		expect(chip(w, "All").attributes("aria-selected")).toBe("false");

		await chip(w, "All").trigger("click");
		expect(headings(w)).toEqual(["Featured", "Productivity", "Communication", "Developer"]);
	});

	it("chips appear once there are two categories", async () => {
		listConnectors.mockResolvedValue(catalog(notion(), connector("asana", "Asana", [app("asana", "Asana")])));
		let w = await mountCatalog();
		expect(w.find('[role="tablist"]').exists()).toBe(false);

		listConnectors.mockResolvedValue(catalog(notion(), github()));
		setActivePinia(createPinia());
		w = await mountCatalog();
		expect(w.find('[role="tablist"]').attributes("aria-label")).toBe("Categories");
		expect(chips(w).map((c) => c.text())).toEqual(["All", "Productivity", "Developer"]);
	});

	it("the query prop filters across sections", async () => {
		const w = await mountCatalog();
		await w.setProps({ query: "  GOOGLE " });
		expect(headings(w)).toEqual(["Results"]);
		expect(cardNames(w)).toEqual(["Gmail", "Google Calendar", "Google Drive", "Google Docs"]);
		// One flat list of matches: the category chips have nothing to narrow.
		expect(w.find('[role="tablist"]').exists()).toBe(false);

		await w.setProps({ query: "databases" });
		expect(cardNames(w)).toEqual(["Notion"]);

		await w.setProps({ query: "" });
		expect(headings(w)[0]).toBe("Featured");
	});

	it("a null query reads as no search", async () => {
		// Production always sends a string (the page's search ref); this pins the guard that keeps a
		// stray null from throwing in trim() and taking the directory down.
		const w = await mountCatalog({ query: null });
		expect(headings(w)[0]).toBe("Featured");
		expect(w.find('[data-test="no-match"]').text()).toBe("");
	});

	it("says when no app matches", async () => {
		const w = await mountCatalog();
		expect(w.find('[data-test="no-match"]').text()).toBe("");

		await w.setProps({ query: " salesforce " });
		expect(w.find('[data-test="no-match"]').text()).toBe("No apps match “salesforce”.");
		expect(w.findAll('[data-test="app-card"]')).toHaveLength(0);
		expect(w.find('[data-test="custom-url-card"]').exists()).toBe(true);
	});

	it("ends with the Connect by URL card", async () => {
		const w = await mountCatalog();
		expect(lastCardIsCustom(w)).toBe(true);
		await chip(w, "Communication").trigger("click");
		expect(lastCardIsCustom(w)).toBe(true);
		await w.setProps({ query: "notion" });
		expect(lastCardIsCustom(w)).toBe(true);
		await w.setProps({ query: "nothing like this" });
		expect(lastCardIsCustom(w)).toBe(true);

		const custom = w.find('[data-test="custom-url-card"]');
		expect(custom.text()).toContain("Don't see your app?");
		await custom.find('[data-test="custom-url"]').trigger("click");
		expect(w.emitted("custom")).toHaveLength(1);
	});

	it("card open emits open-app with the entry", async () => {
		const w = await mountCatalog();
		const card = section(w, "Productivity")
			.findAll('[data-test="app-card"]')
			.find((c) => c.find("h3").text() === "Notion");
		await card.find('button[aria-label="Add Notion"]').trigger("click");
		const [[entry]] = w.emitted("open-app");
		expect(entry).toMatchObject({ id: "notion:notion", appKey: "notion", state: "available" });
		expect(entry.connector.slug).toBe("notion");
	});

	it("an AR without the catalog shows the Connect by URL card alone", async () => {
		// FAC chat/api/connectors.py: an AR or SDK without list_connectors.
		listConnectors.mockResolvedValue({ supported: false, connectors: [] });
		const w = await mountCatalog();
		expect(w.findAll('[data-test="directory-section"]')).toHaveLength(0);
		expect(w.find('[data-test="no-match"]').text()).toBe("");
		expect(w.findAll("article")).toHaveLength(1);
		expect(lastCardIsCustom(w)).toBe(true);
	});

	it("a chosen category that leaves the catalog shows every app again", async () => {
		// The page loaded the list before any change could happen (useConnectionsPage onMounted).
		await useConnectionsStore().load();
		const w = await mountCatalog();
		await chip(w, "Developer").trigger("click");
		expect(headings(w)).toEqual(["Developer"]);

		// A connection change elsewhere re-reads the catalog, which no longer lists GitHub.
		listConnectors.mockResolvedValue(catalog(google(), notion()));
		list.mockResolvedValue({ connections: [{ server_name: "Notion", status: "Active" }] });
		await useConnectionsStore().load({ force: true });
		await flushPromises();
		expect(headings(w)).toEqual(["Featured", "Productivity", "Communication"]);
		expect(chip(w, "All").attributes("aria-selected")).toBe("true");
	});
});
