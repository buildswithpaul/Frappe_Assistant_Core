import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import SkippedPacksNotice from "./SkippedPacksNotice.vue";

const notices = [
	{ pack_id: "ops-basics", pack: "p1", title: "Ops Basics", missing: ["Needs the crm app, which is not installed."] },
	{ pack_id: "gone", pack: null, title: "Gone Pack", missing: ["Needs the Lead doctype, which this site does not have."] },
];

describe("SkippedPacksNotice", () => {
	it("names each pack FAC Cloud could not install yet, with what it needs", () => {
		const w = mount(SkippedPacksNotice, { props: { notices } });
		expect(w.text()).toContain("Each one says why; install it here once that no longer applies");
		const items = w.findAll('[data-test="skipped-pack"]');
		expect(items).toHaveLength(2);
		expect(items[0].text()).toContain("Ops Basics");
		expect(items[0].text()).toContain("Needs the crm app, which is not installed.");
	});

	it("opens a pack that is still in the catalogue so the admin can install it", async () => {
		const w = mount(SkippedPacksNotice, { props: { notices } });
		const links = w.findAll('[data-test="skipped-pack-open"]');
		expect(links).toHaveLength(1);
		await links[0].trigger("click");
		expect(w.emitted("open")).toEqual([["p1"]]);
	});
});
