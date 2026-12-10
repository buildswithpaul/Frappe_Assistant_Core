import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { useMarketplaceStore } from "@/stores/marketplaceStore";
import PacksTab from "./PacksTab.vue";

vi.mock("@/api/client", () => ({ api: { marketplace: {} } }));

const repos = [
	{ name: "r-off", title: "FAC Marketplace", is_official: 1 },
	{ name: "r-acme", title: "acme/packs", is_official: 0 },
];
const packs = [{ name: "p1", repo: "r-off", title: "Ops Basics", item_counts: { pages: 1 } }];
let skipped = [];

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

		await w.find('[data-test="filter-repo"]').setValue("r-acme");
		expect(store.loadPacks).toHaveBeenLastCalledWith({ repo: "r-acme", kind: null });
		await w.find('[data-test="filter-kind"]').setValue("pages");
		expect(store.loadPacks).toHaveBeenLastCalledWith({ repo: "r-acme", kind: "pages" });
	});

	it("offers each repo by its title", async () => {
		const { w } = mountTab();
		await flushPromises();
		const labels = w.findAll('[data-test="filter-repo"] option').map((o) => o.text());
		expect(labels).toEqual(expect.arrayContaining(["FAC Marketplace", "acme/packs"]));
	});

	it("opens the repos from the Repos button", async () => {
		const { w } = mountTab();
		await flushPromises();
		expect(w.findComponent({ name: "ReposPanel" }).exists()).toBe(false);
		await w.find('[data-test="open-repos"]').trigger("click");
		expect(w.findComponent({ name: "ReposPanel" }).exists()).toBe(true);
	});

	it("asks to open a pack's page when its card is picked", async () => {
		const { w } = mountTab();
		await flushPromises();
		await w.find('[data-test="pack-card"]').trigger("click");
		expect(w.emitted("open")).toEqual([["p1"]]);
	});
});
