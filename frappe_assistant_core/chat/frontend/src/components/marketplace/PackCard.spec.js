import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import PackCard from "./PackCard.vue";

const pack = {
	name: "p1",
	title: "Ops Basics",
	description: "Daily operations helpers.",
	version: "1.0.0",
	item_counts: { skills: 1, prompts: 2, pages: 1 },
	installed_status: null,
};

describe("PackCard", () => {
	it("shows the pack's title, version and what it holds", () => {
		const w = mount(PackCard, { props: { pack, repoTitle: "FAC Marketplace" } });
		expect(w.text()).toContain("Ops Basics");
		expect(w.text()).toContain("1.0.0");
		expect(w.text()).toContain("FAC Marketplace");
		expect(w.find('[data-test="pack-includes"]').text()).toBe("1 page, plus skills and prompts");
	});

	it("says what a pack holds in plain words: its pages first", () => {
		const includes = (item_counts) =>
			mount(PackCard, { props: { pack: { ...pack, item_counts } } }).find('[data-test="pack-includes"]').text();
		expect(includes({ pages: 2 })).toBe("2 pages");
		expect(includes({ skills: 3, prompts: 1 })).toBe("Skills and prompts");
	});

	it("shows the pack's first page screenshot as its thumbnail", () => {
		const url = "https://raw.githubusercontent.com/acme/packs/c1/packs/ops/pages/board/preview.png";
		const w = mount(PackCard, { props: { pack: { ...pack, preview_url: url } } });
		expect(w.find('[data-test="pack-thumb"]').attributes("src")).toBe(url);
		const bare = mount(PackCard, { props: { pack } });
		expect(bare.find('[data-test="pack-thumb"]').exists()).toBe(false);
		expect(bare.find('[data-test="pack-thumb-empty"]').exists()).toBe(true);
	});

	it("shows the pack's category before its version", () => {
		const w = mount(PackCard, { props: { pack: { ...pack, category: "HR & Payroll" } } });
		expect(w.find('[data-test="pack-category"]').text()).toBe("HR & Payroll");
		expect(mount(PackCard, { props: { pack } }).find('[data-test="pack-category"]').exists()).toBe(false);
	});

	it("says when the pack is installed, and when an update waits", () => {
		const w = mount(PackCard, { props: { pack: { ...pack, installed_status: "Update available" } } });
		expect(w.find('[data-test="pack-status"]').text()).toBe("Update available");
	});

	it("emits open with the pack's name", async () => {
		const w = mount(PackCard, { props: { pack } });
		await w.trigger("click");
		expect(w.emitted("open")).toEqual([["p1"]]);
	});
});
