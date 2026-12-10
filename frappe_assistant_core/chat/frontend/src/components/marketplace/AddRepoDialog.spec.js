import { afterEach, describe, expect, it } from "vitest";
import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import AddRepoDialog from "./AddRepoDialog.vue";

afterEach(() => document.body.replaceChildren());
enableAutoUnmount(afterEach);

describe("AddRepoDialog", () => {
	it("warns that a repo's packs run with the access their pages declare", async () => {
		mount(AddRepoDialog, { props: { open: true }, attachTo: document.body });
		await flushPromises();
		expect(document.querySelector('[data-test="add-repo-warning"]').textContent.trim()).toBe(
			"Packs from this repo will run on your site with the access their pages declare. Add only repos you trust, and read a pack before you install it."
		);
	});

	it("emits the url and ref when Add is pressed", async () => {
		const w = mount(AddRepoDialog, { props: { open: true }, attachTo: document.body });
		await flushPromises();
		const url = document.querySelector('[data-test="add-repo-url"]');
		url.value = " https://github.com/acme/packs ";
		url.dispatchEvent(new Event("input"));
		await flushPromises();
		document.querySelector('[data-test="add-repo-confirm"]').click();
		expect(w.emitted("add")).toEqual([[{ url: "https://github.com/acme/packs", ref: "" }]]);
	});
});
