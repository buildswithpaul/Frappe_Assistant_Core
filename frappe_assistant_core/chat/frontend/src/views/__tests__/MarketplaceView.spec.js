import { describe, expect, it } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { createMemoryHistory, createRouter } from "vue-router";
import { useUserStore } from "@/stores/userStore";
import MarketplaceView from "@/views/MarketplaceView.vue";

const Blank = { render: () => null };

async function mountView({ admin, templates, path = "/marketplace" }) {
	const pinia = createPinia();
	setActivePinia(pinia);
	// The router's guards and boot set these in production; the view only reads them.
	Object.assign(useUserStore(), { isAdmin: admin, capabilities: { marketplace: { marketplace_enabled: templates } } });
	const router = createRouter({
		history: createMemoryHistory(),
		routes: [
			{ path: "/marketplace", name: "marketplace", component: Blank },
			{ path: "/marketplace/packs/:pack", name: "marketplace-pack", component: Blank },
		],
	});
	await router.push(path);
	const w = mount(MarketplaceView, {
		global: {
			plugins: [pinia, router],
			stubs: {
				FullPageShell: { template: "<div><slot /></div>" },
				PacksTab: { name: "PacksTab", template: "<div data-test='packs-tab' />" },
				WorkflowMarketplace: { name: "WorkflowMarketplace", template: "<div data-test='workflows-tab' />" },
				PackDetail: true,
			},
		},
	});
	await flushPromises();
	return w;
}
const tabLabels = (w) => w.findAll('[data-test="marketplace-tabs"] button').map((b) => b.text());

describe("MarketplaceView", () => {
	it("gives an admin both tabs when AR offers workflow templates", async () => {
		const w = await mountView({ admin: true, templates: true });
		expect(tabLabels(w)).toEqual(["Packs", "Workflows"]);
		expect(w.find('[data-test="packs-tab"]').exists()).toBe(true);
	});

	it("falls back to Packs for an admin when the Workflows tab is not offered", async () => {
		const w = await mountView({ admin: true, templates: false, path: "/marketplace?tab=workflows" });
		expect(w.find('[data-test="marketplace-tabs"]').exists()).toBe(false);
		expect(w.find('[data-test="packs-tab"]').exists()).toBe(true);
		expect(w.find('[data-test="workflows-tab"]').exists()).toBe(false);
	});

	it("shows a member only the Workflows tab", async () => {
		const w = await mountView({ admin: false, templates: true });
		expect(w.find('[data-test="packs-tab"]').exists()).toBe(false);
		expect(w.find('[data-test="workflows-tab"]').exists()).toBe(true);
		expect(tabLabels(w)).not.toContain("Packs");
	});
});
