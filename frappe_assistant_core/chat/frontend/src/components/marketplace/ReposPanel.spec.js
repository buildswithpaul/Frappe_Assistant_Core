import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import ReposPanel from "./ReposPanel.vue";

const repos = [
	{ name: "r-off", title: "FAC Marketplace", url: "https://github.com/FAC-Suite/fac-marketplace", is_official: 1, auto_update: 1, sync_status: "OK", pack_count: 3 },
	{ name: "r-acme", title: "acme/packs", url: "https://github.com/acme/packs", is_official: 0, auto_update: 0, sync_status: "Failed", sync_error: "Archive is larger than 20 MB.", pack_count: 0 },
];
const row = (w, name) => w.find(`[data-test="repo-${name}"]`);

describe("ReposPanel", () => {
	it("hides Remove for the official repo and offers it for others", () => {
		const w = mount(ReposPanel, { props: { repos } });
		expect(row(w, "r-off").find('[data-test="repo-remove"]').exists()).toBe(false);
		expect(row(w, "r-acme").find('[data-test="repo-remove"]').exists()).toBe(true);
	});

	it("shows a repo's sync error", () => {
		const w = mount(ReposPanel, { props: { repos } });
		expect(row(w, "r-acme").find('[data-test="repo-sync-error"]').text()).toContain("Archive is larger than 20 MB.");
		expect(row(w, "r-off").find('[data-test="repo-sync-error"]').exists()).toBe(false);
	});

	it("shows the notes from a repo's last sync, such as a page with no preview", () => {
		const note = "Pack ops: page board has no preview.png, so admins cannot see it before installing.";
		const w = mount(ReposPanel, { props: { repos: [{ ...repos[1], sync_error: null, sync_notices: [note] }, repos[0]] } });
		const notes = row(w, "r-acme").find('[data-test="repo-notices"]');
		expect(notes.find("summary").text()).toBe("1 note from the last sync");
		expect(notes.text()).toContain(note);
		expect(row(w, "r-off").find('[data-test="repo-notices"]').exists()).toBe(false);
	});

	it("asks to sync and to remove a repo by its name", async () => {
		const w = mount(ReposPanel, { props: { repos } });
		await row(w, "r-acme").find('[data-test="repo-sync"]').trigger("click");
		await row(w, "r-acme").find('[data-test="repo-remove"]').trigger("click");
		expect(w.emitted("sync")).toEqual([["r-acme"]]);
		expect(w.emitted("remove")).toEqual([["r-acme"]]);
	});
});
