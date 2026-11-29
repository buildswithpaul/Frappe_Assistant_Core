import { describe, it, expect, beforeEach, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { setActivePinia, createPinia } from "pinia";
import SlashMenu from "../SlashMenu.vue";
import { useTemplateStore } from "@/stores/templateStore";
import { useConnectionsStore } from "@/stores/connectionsStore";

const tpl = (name, extra = {}) => ({ name, title: name, description: "", ...extra });
const conn = (server_name, extra = {}) => ({ server_name, enabled: 1, status: "Active", managed: 0, ...extra });

// Production reaches this state when templateStore.load() and connectionsStore.load() resolve.
function setup({ templates, pinned = [], connections, loaded = true }) {
	setActivePinia(createPinia());
	const templateStore = useTemplateStore();
	templateStore.templates = templates;
	templateStore.pinnedNames = pinned;
	const store = useConnectionsStore();
	vi.spyOn(store, "load").mockResolvedValue();
	store.connections = connections;
	store.loaded = loaded;
	return mount(SlashMenu, { props: { open: true } });
}

// AR's platform prompt shape (assistant_runtime/api/prompts.py 535-540).
const platform = (name, extra = {}) =>
	tpl(`platform:${name}`, { original_name: name, server: "platform", ...extra });

describe("SlashMenu", () => {
	beforeEach(() => vi.restoreAllMocks());

	it("shows two sections for the same prompt name and picks the GitLab row", async () => {
		const gitlab = tpl("GitLab:review", { server: "GitLab" });
		const wrapper = setup({
			templates: [tpl("GitHub:review", { server: "GitHub" }), gitlab],
			connections: [conn("GitHub"), conn("GitLab")],
		});
		const labels = wrapper.findAll(".section-label").map((l) => l.text().replace(/^\S+\s/, ""));
		expect(labels).toEqual(["GitHub", "GitLab"]);
		const rows = wrapper.findAll(".menu-row");
		await rows[1].trigger("mousedown");
		expect(wrapper.emitted("pick")[0][0]).toEqual(gitlab);
	});

	it("shows a title-less server prompt by its own name, not the prefixed one", async () => {
		const prompt = tpl("GitHub:review-pr", { title: undefined, original_name: "review-pr", server: "GitHub" });
		const wrapper = setup({ templates: [prompt], connections: [conn("GitHub")] });
		expect(wrapper.find(".row-title").text()).toBe("review-pr");
		await wrapper.find(".menu-row").trigger("mousedown");
		expect(wrapper.emitted("pick")[0][0].name).toBe("GitHub:review-pr");
	});

	it("surfaces the GitLab prompt for the query gitlab:rev", () => {
		const wrapper = setup({
			templates: [tpl("GitHub:review", { server: "GitHub" }), tpl("GitLab:review", { server: "GitLab" })],
			connections: [conn("GitHub"), conn("GitLab")],
		});
		wrapper.setProps({ query: "gitlab:rev" });
		return wrapper.vm.$nextTick().then(() => {
			expect(wrapper.findAll(".menu-row")).toHaveLength(1);
			expect(wrapper.text()).toContain("GitLab");
		});
	});

	it("omits prompts from a disabled or expired server", () => {
		const wrapper = setup({
			templates: [tpl("Off:a", { server: "Off" }), tpl("Old:b", { server: "Old" }), tpl("On:c", { server: "On" })],
			connections: [conn("Off", { enabled: 0 }), conn("Old", { status: "Expired" }), conn("On")],
		});
		expect(wrapper.findAll(".menu-row")).toHaveLength(1);
		expect(wrapper.text()).not.toContain("Off:a");
	});

	it("shows five rows for a server with six prompts", () => {
		const wrapper = setup({
			templates: Array.from({ length: 6 }, (_, i) => tpl(`S:p${i}`, { server: "S" })),
			connections: [conn("S")],
		});
		expect(wrapper.findAll(".menu-row")).toHaveLength(5);
	});

	it("ends with the connect hint when no external server is connected, and emits open-connections", async () => {
		const wrapper = setup({ templates: [tpl("plain")], connections: [conn("Managed", { managed: 1 })] });
		const hint = wrapper.find(".connect-hint");
		expect(hint.text()).toBe("Connect GitHub, Notion… to add commands here");
		await hint.trigger("mousedown");
		expect(wrapper.emitted("open-connections")).toHaveLength(1);
	});

	it("hides the hint once an external server is connected", () => {
		const wrapper = setup({ templates: [tpl("plain")], connections: [conn("GitHub")] });
		expect(wrapper.find(".connect-hint").exists()).toBe(false);
	});

	it("navigates by keyboard across pinned, pack, server and other rows in render order", async () => {
		const templates = [
			tpl("other-1"),
			tpl("S:server-1", { server: "S" }),
			tpl("pack-1", { pack: "services" }),
			tpl("pinned-1"),
		];
		const wrapper = setup({ templates, pinned: ["pinned-1"], connections: [conn("S")] });
		const order = ["pinned-1", "pack-1", "S:server-1", "other-1"];
		expect(wrapper.findAll(".menu-row").map((r) => r.find(".row-title").text())).toEqual(order);
		for (let i = 0; i < order.length; i++) {
			wrapper.vm.pickActive();
			expect(wrapper.emitted("pick")[i][0].name).toBe(order[i]);
			wrapper.vm.move(1);
		}
		// wrapped back to the first row
		wrapper.vm.pickActive();
		expect(wrapper.emitted("pick")[4][0].name).toBe("pinned-1");
	});

	it("loads connections when the menu opens and nothing has loaded them", async () => {
		setActivePinia(createPinia());
		const store = useConnectionsStore();
		const load = vi.spyOn(store, "load").mockResolvedValue();
		const wrapper = mount(SlashMenu, { props: { open: false } });
		await wrapper.setProps({ open: true });
		expect(load).toHaveBeenCalled();
	});

	it("shows platform prompts beside connected servers, pinned ones included", () => {
		const wrapper = setup({
			templates: [platform("sales_analysis"), platform("crm_analysis"), tpl("GitHub:review", { server: "GitHub" })],
			pinned: ["platform:crm_analysis"],
			connections: [conn("GitHub")],
		});
		const labels = wrapper.findAll(".section-label").map((l) => l.text().replace(/^\S+\s/, ""));
		expect(labels).toEqual(["Pinned", "GitHub", "Other"]);
		expect(wrapper.findAll(".menu-row")).toHaveLength(3);
	});

	it("shows server prompts and no connect hint before the connection list loads", () => {
		// Production: the / menu opens while connectionsStore.load() is still in flight.
		const wrapper = setup({
			templates: [tpl("GitHub:review", { server: "GitHub" })],
			pinned: ["GitHub:review"],
			connections: [],
			loaded: false,
		});
		expect(wrapper.findAll(".menu-row")).toHaveLength(1);
		expect(wrapper.find(".connect-hint").exists()).toBe(false);
	});

	it("keeps the highlight on a row when the rows shrink while open", async () => {
		// Production: the list arrives while the menu is open and drops a disabled server's prompts.
		const wrapper = setup({
			templates: [tpl("plain"), tpl("Off:a", { server: "Off" }), tpl("Off:b", { server: "Off" })],
			connections: [],
			loaded: false,
		});
		wrapper.vm.move(-1);
		const store = useConnectionsStore();
		store.connections = [conn("Off", { enabled: 0 })];
		store.loaded = true;
		await wrapper.vm.$nextTick();
		wrapper.vm.pickActive();
		expect(wrapper.emitted("pick")[0][0].name).toBe("plain");
	});
});
