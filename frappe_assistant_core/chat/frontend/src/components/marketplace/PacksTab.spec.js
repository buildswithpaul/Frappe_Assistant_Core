import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { Dropdown } from "frappe-ui";
import { useMarketplaceStore } from "@/stores/marketplaceStore";
import PacksTab from "./PacksTab.vue";

vi.mock("@/api/client", () => ({ api: { marketplace: {} } }));

const repos = [
	{ name: "r-off", title: "FAC Marketplace", is_official: 1 },
	{ name: "r-acme", title: "acme/packs", is_official: 0 },
];
const PACKS = [{ name: "p1", repo: "r-off", title: "Ops Basics", item_counts: { pages: 1 } }];
let packs = PACKS;
let skipped = [];

const repoOption = (w, label) => w.findComponent(Dropdown).props("options").find((o) => o.label === label);
const kindButton = (w, label) =>
	w.findAll('[data-test="filter-kind"] button').find((b) => b.text() === label);

function mountTab() {
	setActivePinia(createPinia());
	const store = useMarketplaceStore();
	store.loadRepos = vi.fn(async () => (store.repos = repos));
	store.loadPacks = vi.fn(async () => (store.packs = packs));
	store.loadSkipped = vi.fn(async () => (store.skipped = skipped));
	const w = mount(PacksTab, { global: { stubs: { ReposPanel: true } } });
	return { w, store };
}

describe("PacksTab", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		skipped = [];
		packs = PACKS;
	});

	it("shows the packs FAC Cloud could not install yet, and opens one from the notice", async () => {
		skipped = [{ pack_id: "ops-basics", pack: "p1", title: "Ops Basics", missing: ["Needs the crm app."] }];
		const { w, store } = mountTab();
		await flushPromises();
		expect(store.loadSkipped).toHaveBeenCalled();
		expect(w.find('[data-test="skipped-packs"]').exists()).toBe(true);
		await w.find('[data-test="skipped-pack-open"]').trigger("click");
		expect(w.emitted("open")).toEqual([["p1"]]);
	});

	it("shows no notice when every pack from FAC Cloud was installed", async () => {
		const { w } = mountTab();
		await flushPromises();
		expect(w.find('[data-test="skipped-packs"]').exists()).toBe(false);
	});

	it("loads every pack at first, then the repo and kind the admin picks", async () => {
		const { w, store } = mountTab();
		await flushPromises();
		expect(store.loadPacks).toHaveBeenLastCalledWith({ repo: null, kind: null });
		expect(w.findAll('[data-test="pack-card"]')).toHaveLength(1);

		repoOption(w, "acme/packs").onClick();
		await flushPromises();
		expect(store.loadPacks).toHaveBeenLastCalledWith({ repo: "r-acme", kind: null });
		expect(w.find('[data-test="filter-repo"]').text()).toBe("acme/packs");

		await kindButton(w, "Pages").trigger("click");
		expect(store.loadPacks).toHaveBeenLastCalledWith({ repo: "r-acme", kind: "pages" });
		await kindButton(w, "All").trigger("click");
		expect(store.loadPacks).toHaveBeenLastCalledWith({ repo: "r-acme", kind: null });
	});

	it("offers each repo by its title, after All repos", async () => {
		const { w } = mountTab();
		await flushPromises();
		const labels = w.findComponent(Dropdown).props("options").map((o) => o.label);
		expect(labels).toEqual(["All repos", "FAC Marketplace", "acme/packs"]);
	});

	it("shows the repos beside the packs without a click", async () => {
		const { w } = mountTab();
		await flushPromises();
		expect(w.findComponent({ name: "ReposPanel" }).exists()).toBe(true);
	});

	it("offers to clear filters that match nothing, and clearing loads every pack", async () => {
		const { w, store } = mountTab();
		await flushPromises();
		store.loadPacks = vi.fn(async () => (store.packs = []));
		await kindButton(w, "Pages").trigger("click");
		await flushPromises();
		expect(w.find('[data-test="packs-empty"]').text()).toContain("No packs match these filters");
		await w.find('[data-test="clear-filters"]').trigger("click");
		expect(store.loadPacks).toHaveBeenLastCalledWith({ repo: null, kind: null });
	});

	it("opens Add repo from the empty list", async () => {
		packs = [];
		const { w } = mountTab();
		await flushPromises();
		await w.find('[data-test="empty-add-repo"]').trigger("click");
		expect(w.findComponent({ name: "AddRepoDialog" }).props("open")).toBe(true);
	});

	it("asks to open a pack's page when its card is picked", async () => {
		const { w } = mountTab();
		await flushPromises();
		await w.find('[data-test="pack-card"]').trigger("click");
		expect(w.emitted("open")).toEqual([["p1"]]);
	});
});
