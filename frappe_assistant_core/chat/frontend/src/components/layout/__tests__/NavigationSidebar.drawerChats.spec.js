import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { nextTick } from "vue";
import { mount, flushPromises } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";

const nav = vi.hoisted(() => ({ route: null, push: null }));
vi.mock("vue-router", async () => {
	const { reactive } = await import("vue");
	nav.route = reactive({ path: "/pages", fullPath: "/pages", params: {} });
	return { useRoute: () => nav.route, useRouter: () => ({ push: nav.push }) };
});
vi.mock("@/api/client", () => ({
	api: {
		chat: {
			getSessions: vi.fn().mockResolvedValue([{ session_id: "s1", title: "Overdue invoices", modified: "2026-12-04 10:00:00" }]),
		},
		projects: {},
	},
}));
vi.mock("frappe-ui", () => ({ call: vi.fn().mockResolvedValue({}) }));

import NavigationSidebar from "@/components/layout/NavigationSidebar.vue";
import { api } from "@/api/client";

// Redmine #35466: the drawer showed the chat list on chat screens only, so on Pages,
// Settings and the rest a phone got the bare icon rail instead of the same menu.
const ChatPanelStub = {
	name: "ChatPanel",
	props: ["sessions", "loading"],
	emits: ["session-selected", "new-chat"],
	template: "<div data-test='panel'><span v-for='s in sessions' :key='s.session_id' class='row'>{{ s.title }}</span></div>",
};
const stubs = { NavRail: { template: "<nav data-test='rail' />" }, ChatPanel: ChatPanelStub };

describe("the drawer on a phone, away from chat", () => {
	let width;
	beforeEach(() => {
		setActivePinia(createPinia());
		nav.push = vi.fn();
		width = window.innerWidth;
		window.innerWidth = 390; // useIsMobile reads the window width on mount, as on a phone
		window.__ = (s) => s;
	});
	afterEach(() => {
		window.innerWidth = width;
	});

	it("shows the chat list, loaded from the chat store", async () => {
		const w = mount(NavigationSidebar, { global: { stubs } });
		await flushPromises();
		await nextTick();
		expect(w.find("[data-test='panel']").exists()).toBe(true);
		expect(api.chat.getSessions).toHaveBeenCalled();
		expect(w.find(".row").text()).toBe("Overdue invoices");
	});

	it("opens a chat and a new chat itself, since this screen handles neither", async () => {
		const w = mount(NavigationSidebar, { global: { stubs } });
		await flushPromises();
		const panel = w.findComponent(ChatPanelStub);
		panel.vm.$emit("session-selected", "s1");
		panel.vm.$emit("new-chat");
		expect(nav.push).toHaveBeenCalledWith("/chat/s1");
		expect(nav.push).toHaveBeenCalledWith("/chat");
		expect(w.emitted("session-selected")).toBeUndefined();
	});
});
