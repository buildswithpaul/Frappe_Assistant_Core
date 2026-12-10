import { afterEach, describe, expect, it } from "vitest";
import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import UpdateDialog from "./UpdateDialog.vue";

afterEach(() => document.body.replaceChildren());
enableAutoUnmount(afterEach);

const preview = (over = {}) => ({
	from_version: "1.0.0",
	to_version: "1.1.0",
	to_commit: "c2",
	added: [],
	removed: [],
	changed: ["board"],
	widens: false,
	widened_pages: [],
	opted_out: [],
	missing: [],
	refusal: null,
	...over,
});
const WIDENING = "This update lets a page do more than before:";

async function open(props) {
	const w = mount(UpdateDialog, { props: { open: true, mode: "update", ...props }, attachTo: document.body });
	await flushPromises();
	return w;
}

describe("UpdateDialog", () => {
	it("says nothing about widening when the update does not widen", async () => {
		await open({ preview: preview() });
		expect(document.body.textContent).not.toContain(WIDENING);
	});

	it("shows the widening copy and the new describe lines when it widens", async () => {
		await open({
			preview: preview({
				widens: true,
				widened_pages: [{ slug: "board", title: "ToDo board", new: false, describe: ["Reads ToDo", "Reads Note"] }],
			}),
		});
		expect(document.body.textContent).toContain(WIDENING);
		const lines = [...document.querySelectorAll('[data-test="widened-line"]')].map((li) => li.textContent.trim());
		expect(lines).toEqual(["Reads ToDo", "Reads Note"]);
	});

	it("says rollback, not update, when a rollback widens", async () => {
		await open({
			mode: "rollback",
			preview: preview({
				widens: true,
				widened_pages: [{ slug: "board", title: "ToDo board", new: false, describe: ["Reads Note"] }],
			}),
		});
		expect(document.body.textContent).toContain("This rollback lets a page do more than before:");
		expect(document.body.textContent).not.toContain(WIDENING);
	});

	it("will not confirm a move the server refuses", async () => {
		const w = await open({ preview: preview({ refusal: "Blocked by the marketplace." }) });
		expect(document.body.textContent).toContain("Blocked by the marketplace.");
		const confirm = document.querySelector('[data-test="update-confirm"]');
		expect(confirm.disabled).toBe(true);
		confirm.click();
		expect(w.emitted("confirm")).toBeUndefined();
	});

	it("emits confirm from the confirm button", async () => {
		const w = await open({ preview: preview() });
		document.querySelector('[data-test="update-confirm"]').click();
		expect(w.emitted("confirm")).toHaveLength(1);
	});
});
