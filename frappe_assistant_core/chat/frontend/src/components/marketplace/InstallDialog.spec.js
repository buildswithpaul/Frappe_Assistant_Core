import { afterEach, describe, expect, it } from "vitest";
import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import InstallDialog from "./InstallDialog.vue";

afterEach(() => document.body.replaceChildren());
enableAutoUnmount(afterEach);

const page = (over = {}) => ({
	slug: "board",
	title: "ToDo board",
	describe: ["Reads ToDo"],
	suggested_roles_here: ["Sales User", "Projects User"],
	missing: [],
	...over,
});
const preview = (over = {}) => ({
	title: "Ops Basics",
	author: "Acme",
	repo_url: "https://github.com/acme/packs",
	commit: "c1",
	version: "1.0.0",
	missing: [],
	read_scope_problems: [],
	items: [],
	pages: [page()],
	...over,
});

async function open(props) {
	const w = mount(InstallDialog, { props: { open: true, ...props }, attachTo: document.body });
	await flushPromises();
	return w;
}
const installButton = () => document.querySelector('[data-test="install-confirm"]');

describe("InstallDialog", () => {
	it("pre-fills each page's roles from the suggested roles this site has", async () => {
		await open({ preview: preview() });
		expect(document.querySelector('[data-test="roles-board"]').value).toBe("Sales User, Projects User");
	});

	it("sends the roles per page when Install is pressed", async () => {
		const w = await open({ preview: preview() });
		installButton().click();
		expect(w.emitted("install")).toEqual([[{ board: ["Sales User", "Projects User"] }]]);
	});

	it("disables Install and shows each missing line when any exist", async () => {
		const missing = ["Needs the erpnext app, which is not installed.", "Needs the Task doctype, which this site does not have."];
		const w = await open({ preview: preview({ missing }) });
		const shown = [...document.querySelectorAll('[data-test="missing-line"]')].map((li) => li.textContent.trim());
		expect(shown).toEqual(missing);
		expect(installButton().disabled).toBe(true);
		installButton().click();
		expect(w.emitted("install")).toBeUndefined();
	});

	it("enables Install when nothing is missing", async () => {
		await open({ preview: preview() });
		expect(document.querySelectorAll('[data-test="missing-line"]')).toHaveLength(0);
		expect(installButton().disabled).toBe(false);
	});
});
