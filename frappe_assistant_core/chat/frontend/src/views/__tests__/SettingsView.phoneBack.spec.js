import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { createRouter, createMemoryHistory } from "vue-router";
import { setActivePinia, createPinia } from "pinia";
import SettingsView from "@/views/SettingsView.vue";

// Redmine #35466: a settings section on a phone goes back from the header, as a phone app
// does, and the header names the section.
const Leaf = { template: "<div class='leaf'>leaf</div>" };

async function mountAt(path) {
	const router = createRouter({
		history: createMemoryHistory(),
		routes: [
			{ path: "/settings", component: SettingsView, children: [{ path: "notifications", component: Leaf }] },
		],
	});
	router.push(path);
	await router.isReady();
	const w = mount(SettingsView, {
		global: {
			plugins: [router],
			stubs: { NavigationSidebar: true, SettingsSidebar: true },
		},
	});
	await flushPromises();
	return { w, router };
}

describe("settings on a phone", () => {
	let width;
	beforeEach(() => {
		setActivePinia(createPinia());
		width = window.innerWidth;
		window.innerWidth = 390; // useIsMobile reads the window width on mount, as on a phone
	});
	afterEach(() => {
		window.innerWidth = width;
	});

	it("puts the way back in the header, titled with the section", async () => {
		const { w, router } = await mountAt("/settings/notifications");
		const header = w.find(".settings-topbar");
		expect(header.find("[data-test='settings-back']").exists()).toBe(true);
		expect(header.find("[aria-label='Open navigation']").exists()).toBe(false);
		expect(header.find(".settings-topbar-title").text()).toBe("Notifications");
		expect(w.find(".settings-content").text()).not.toContain("‹");

		await header.find("[data-test='settings-back']").trigger("click");
		await flushPromises();
		expect(router.currentRoute.value.path).toBe("/settings");
	});

	it("keeps the menu button on the settings list itself", async () => {
		const { w } = await mountAt("/settings");
		const header = w.find(".settings-topbar");
		expect(header.find("[aria-label='Open navigation']").exists()).toBe(true);
		expect(header.find("[data-test='settings-back']").exists()).toBe(false);
	});
});
