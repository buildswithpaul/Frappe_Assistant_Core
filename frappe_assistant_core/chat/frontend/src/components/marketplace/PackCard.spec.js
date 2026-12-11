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
		expect(w.find('[data-test="pack-counts"]').text()).toMatch(/1 skill.*2 prompts.*1 page/);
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
