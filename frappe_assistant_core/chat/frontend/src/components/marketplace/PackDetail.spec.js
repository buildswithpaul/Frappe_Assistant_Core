import { describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { useMarketplaceStore } from "@/stores/marketplaceStore";
import { testRouter } from "@/test-utils/router";
import PackDetail from "./PackDetail.vue";

vi.mock("@/api/client", () => ({ api: { marketplace: {} } }));

const BLOB = "https://github.com/acme/packs/blob/c1/packs/ops/skills/review.md";
const TREE = "https://github.com/acme/packs/tree/c1/packs/ops/pages/board";
const preview = {
	title: "Ops Basics",
	author: "Acme",
	repo_url: "https://github.com/acme/packs",
	commit: "c1",
	version: "1.0.0",
	missing: [],
	items: [{ kind: "skills", key: "review", title: "Daily review", source_url: BLOB }],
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
const pack = {
	name: "p1",
	title: "Ops Basics",
	description: "Daily operations helpers.",
	installed: "IP-1",
	installed_status: "Installed",
	can_roll_back: false,
	installed_items: [
		{ doctype: "FAC Page", name: "board", key: "board", opted_out: 0 },
		{ doctype: "FAC Skill", name: "SK-1", key: "review", opted_out: 0 },
	],
};

async function mountDetail() {
	setActivePinia(createPinia());
	const store = useMarketplaceStore();
	store.packs = [pack];
	store.loadPacks = vi.fn();
	store.previewInstall = vi.fn().mockResolvedValue(preview);
	const w = mount(PackDetail, {
		props: { pack: "p1" },
		global: { plugins: [testRouter([{ path: "/marketplace", name: "marketplace", component: { render: () => null } }])] },
		attachTo: document.body,
	});
	await flushPromises();
	return { w, store };
}

describe("PackDetail", () => {
	it("lists what each page reads and changes, from describe", async () => {
		const { w } = await mountDetail();
		const lines = w.findAll('[data-test="page-describe"] li').map((li) => li.text());
		expect(lines).toEqual(["Reads ToDo", "Changes ToDo: status"]);
		expect(w.find('[data-test="page-preview"]').attributes("src")).toBe(preview.pages[0].preview_url);
	});

	it("links each item and page to its files in the repo at the pack's commit", async () => {
		const { w } = await mountDetail();
		const hrefs = w.findAll('[data-test="source-link"]').map((a) => a.attributes("href"));
		expect(hrefs).toEqual(expect.arrayContaining([BLOB, TREE]));
		expect(hrefs.every((href) => href.includes("/c1/"))).toBe(true);
	});

	it("names every record in the uninstall confirmation", async () => {
		const { w } = await mountDetail();
		await w.find('[data-test="uninstall"]').trigger("click");
		await flushPromises();
		expect(document.body.textContent).toContain(
			"Uninstall Ops Basics? This deletes: FAC Page board, FAC Skill SK-1."
		);
		w.unmount();
	});

	it("offers Update only when one waits, and Roll back only when there is an earlier version", async () => {
		const { w } = await mountDetail();
		expect(w.find('[data-test="update"]').exists()).toBe(false);
		expect(w.find('[data-test="rollback"]').exists()).toBe(false);
		expect(w.find('[data-test="install"]').exists()).toBe(false);
		w.unmount();
	});
});
