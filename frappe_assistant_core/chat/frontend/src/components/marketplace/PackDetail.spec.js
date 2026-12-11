import { describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { useMarketplaceStore } from "@/stores/marketplaceStore";
import { testRouter } from "@/test-utils/router";
import PackDetail from "./PackDetail.vue";

vi.mock("@/api/client", () => ({ api: { marketplace: {} } }));

const BLOB = "https://github.com/acme/packs/blob/c1/packs/ops/skills/review.md";
const TREE = "https://github.com/acme/packs/tree/c1/packs/ops/pages/board";
const catalogue = {
	title: "Ops Basics",
	author: "Acme",
	repo_url: "https://github.com/acme/packs",
	commit: "c1",
	version: "1.0.0",
	missing: [],
	items: [
		{ kind: "skills", key: "review", title: "Daily review", description: "Walk through the day.", source_url: BLOB },
		{ kind: "prompts", key: "sum", title: "Summarise todos", description: "Summarise open todos.", source_url: BLOB },
	],
	pages: [
		{
			slug: "board",
			title: "ToDo board",
			describe: ["Reads ToDo", "Changes ToDo: status"],
			suggested_roles_here: [],
			missing: [],
			preview_url: "https://raw.githubusercontent.com/acme/packs/c1/packs/ops/pages/board/preview.png",
			source_url: TREE,
		},
	],
};
// The catalogue has moved on to c2, which reads less; the site still runs c1.
const installed = {
	version: "1.0.0",
	commit: "c1",
	repo_url: "https://github.com/acme/packs",
	items: [{ kind: "skills", key: "review", title: "Daily review", source_url: BLOB }],
	pages: [{ slug: "board", title: "ToDo board", describe: ["Reads ToDo", "Changes ToDo: status"], source_url: TREE }],
	records: [
		{ doctype: "FAC Page", name: "board", key: "board", title: "ToDo board", deletable: true },
		{ doctype: "FAC Skill", name: "SK-1", key: "review", title: "Daily review", deletable: true },
		{ doctype: "Prompt Template", name: "PT-1", key: "gone", title: "Gone prompt", deletable: false },
	],
};
const pack = (over = {}) => ({
	name: "p1",
	title: "Ops Basics",
	description: "Daily operations helpers.",
	version: "1.0.0",
	category: "General",
	requires: { apps: ["erpnext"] },
	...over,
});
const installedPack = pack({ version: "1.1.0", installed: "IP-1", installed_status: "Update available", installed_version: "1.0.0", can_roll_back: false });

async function mountDetail(record) {
	setActivePinia(createPinia());
	const store = useMarketplaceStore();
	store.packs = [record];
	store.loadPacks = vi.fn();
	store.previewInstall = vi.fn().mockResolvedValue({ ...catalogue, commit: "c2", version: "1.1.0", pages: [{ ...catalogue.pages[0], describe: ["Reads ToDo"] }] });
	store.installedContents = vi.fn().mockResolvedValue(installed);
	if (!record.installed) store.previewInstall = vi.fn().mockResolvedValue(catalogue);
	const w = mount(PackDetail, {
		props: { pack: "p1" },
		global: { plugins: [testRouter([{ path: "/marketplace", name: "marketplace", component: { render: () => null } }])] },
		attachTo: document.body,
	});
	await flushPromises();
	return { w, store };
}

const describeLines = (w) => w.findAll('[data-test="page-describe"] li').map((li) => li.text());
const hrefs = (w) => w.findAll('[data-test="source-link"]').map((a) => a.attributes("href"));

describe("PackDetail", () => {
	it("lists what each page of a pack not yet installed reads and changes, from describe", async () => {
		const { w } = await mountDetail(pack());
		expect(describeLines(w)).toEqual(["Reads ToDo", "Changes ToDo: status"]);
		expect(w.find('[data-test="page-preview"]').attributes("src")).toBe(catalogue.pages[0].preview_url);
		w.unmount();
	});

	it("links each item and page to its files in the repo at the pack's commit", async () => {
		const { w } = await mountDetail(pack());
		expect(hrefs(w)).toEqual(expect.arrayContaining([BLOB, TREE]));
		expect(hrefs(w).every((href) => href.includes("/c1/"))).toBe(true);
		w.unmount();
	});

	it("shows an installed pack as the site runs it, not the catalogue's newer version", async () => {
		const { w, store } = await mountDetail(installedPack);
		expect(store.installedContents).toHaveBeenCalledWith("IP-1");
		expect(w.find('[data-test="contents-version"]').text()).toContain("1.0.0");
		expect(w.find('[data-test="contents-version"]').text()).toContain("c1");
		expect(describeLines(w)).toEqual(["Reads ToDo", "Changes ToDo: status"]);
		expect(hrefs(w).every((href) => href.includes("/c1/"))).toBe(true);
		w.unmount();
	});

	it("names exactly the records uninstall deletes in its confirmation", async () => {
		const { w } = await mountDetail(installedPack);
		await w.find('[data-test="uninstall"]').trigger("click");
		await flushPromises();
		expect(document.body.textContent).toContain(
			"Uninstall Ops Basics? This deletes: FAC Page ToDo board, FAC Skill Daily review."
		);
		expect(document.body.textContent).not.toContain("Gone prompt.");
		w.unmount();
	});

	it("keeps Uninstall disabled until it can name what uninstall deletes", async () => {
		setActivePinia(createPinia());
		const store = useMarketplaceStore();
		store.packs = [installedPack];
		store.loadPacks = vi.fn();
		store.installedContents = vi.fn().mockRejectedValue(new Error("offline"));
		const w = mount(PackDetail, {
			props: { pack: "p1" },
			global: { plugins: [testRouter([{ path: "/marketplace", name: "marketplace", component: { render: () => null } }])] },
		});
		await flushPromises();
		expect(w.find('[data-test="uninstall"]').attributes("disabled")).toBeDefined();
		w.unmount();

		const loaded = await mountDetail(installedPack);
		expect(loaded.w.find('[data-test="uninstall"]').attributes("disabled")).toBeUndefined();
		loaded.w.unmount();
	});

	it("offers a local copy only of records still the pack's", async () => {
		const { w } = await mountDetail(installedPack);
		expect(w.findAll('[data-test="make-local-copy"]')).toHaveLength(2);
		w.unmount();
	});

	it("offers Update when one waits, and Roll back only when there is an earlier version", async () => {
		const { w } = await mountDetail(installedPack);
		expect(w.find('[data-test="update"]').exists()).toBe(true);
		expect(w.find('[data-test="rollback"]').exists()).toBe(false);
		expect(w.find('[data-test="install"]').exists()).toBe(false);
		w.unmount();
	});

	it("names the pack's category and what it needs in the header and side panel", async () => {
		const { w } = await mountDetail(pack());
		expect(w.find('[data-test="pack-category"]').text()).toBe("General");
		expect(w.find('[data-test="pack-requires"]').text()).toContain("erpnext");
		w.unmount();
	});

	it("lists skills and prompts in their own sections, each with its description", async () => {
		const { w } = await mountDetail(pack());
		const skills = w.find('[data-test="section-skills"]');
		const prompts = w.find('[data-test="section-prompts"]');
		expect(skills.text()).toContain("Daily review");
		expect(skills.text()).toContain("Walk through the day.");
		expect(skills.text()).not.toContain("Summarise todos");
		expect(prompts.text()).toContain("Summarise open todos.");
		w.unmount();
	});

	it("says beside Install what the site is missing, and keeps Install off while it is", async () => {
		setActivePinia(createPinia());
		const store = useMarketplaceStore();
		store.packs = [pack()];
		store.loadPacks = vi.fn();
		store.previewInstall = vi.fn().mockResolvedValue({ ...catalogue, missing: ["Needs the hrms app, which is not installed."] });
		const w = mount(PackDetail, {
			props: { pack: "p1" },
			global: { plugins: [testRouter([{ path: "/marketplace", name: "marketplace", component: { render: () => null } }])] },
		});
		await flushPromises();
		expect(w.find('[data-test="install-missing"]').text()).toContain("Needs the hrms app");
		expect(w.find('[data-test="install"]').attributes("disabled")).toBeDefined();
		w.unmount();
	});
});
