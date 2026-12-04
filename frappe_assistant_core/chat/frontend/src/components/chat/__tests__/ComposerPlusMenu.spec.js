import { describe, it, expect, beforeEach } from "vitest";
import { mount } from "@vue/test-utils";
import { setActivePinia, createPinia } from "pinia";
import ComposerPlusMenu from "../ComposerPlusMenu.vue";

describe("ComposerPlusMenu", () => {
	beforeEach(() => {
		setActivePinia(createPinia());
		localStorage.clear();
	});

	it("offers attach and thinking, and hides web search when unavailable", () => {
		const wrapper = mount(ComposerPlusMenu, {
			props: { open: true, webSearchAvailable: false, webSearch: false, thinkingLevel: "off" },
		});
		expect(wrapper.find(".menu-attach").exists()).toBe(true);
		expect(wrapper.find(".menu-thinking").exists()).toBe(true);
		expect(wrapper.find(".menu-web-search").exists()).toBe(false);
	});

	it("emits attach synchronously so the file dialog keeps its user gesture", async () => {
		const wrapper = mount(ComposerPlusMenu, {
			props: { open: true, webSearchAvailable: true, webSearch: false, thinkingLevel: "off" },
		});
		await wrapper.find(".menu-attach").trigger("click");
		expect(wrapper.emitted("attach")).toBeTruthy();
	});

	it("reflects an enabled mode with aria-pressed", () => {
		const wrapper = mount(ComposerPlusMenu, {
			props: { open: true, webSearchAvailable: true, webSearch: true, thinkingLevel: "off" },
		});
		expect(wrapper.find(".menu-web-search").attributes("aria-pressed")).toBe("true");
	});

	it("shows the thinking level text", () => {
		const wrapper = mount(ComposerPlusMenu, {
			props: { open: true, thinkingLevel: "high", thinkingStateText: "High" },
		});
		expect(wrapper.find(".menu-thinking .menu-state").text()).toBe("High");
	});

	it("exposes the thinking item as a menu trigger bound to its menu's open state", async () => {
		const wrapper = mount(ComposerPlusMenu, { props: { open: true, thinkingOpen: false } });
		const item = wrapper.find(".menu-thinking");
		expect(item.attributes("aria-haspopup")).toBe("menu");
		expect(item.attributes("aria-expanded")).toBe("false");
		expect(item.attributes("aria-pressed")).toBeUndefined();
		await wrapper.setProps({ thinkingOpen: true });
		expect(item.attributes("aria-expanded")).toBe("true");
	});

	it("offers one From item per server with resources and emits its name", async () => {
		const wrapper = mount(ComposerPlusMenu, {
			props: { open: true, resourceServers: ["Notion", "GitHub"] },
		});
		const items = wrapper.findAll(".menu-attach-from");
		expect(items.map((i) => i.text())).toEqual(["From Notion…", "From GitHub…"]);
		await items[0].trigger("click");
		expect(wrapper.emitted("attach-from")).toEqual([["Notion"]]);
		expect(wrapper.find(".menu-connect-hint").exists()).toBe(false);
	});

	it("invites a connection when there is nothing to attach from", async () => {
		const wrapper = mount(ComposerPlusMenu, {
			props: { open: true, resourceServers: [], showConnectHint: true },
		});
		const hint = wrapper.find(".menu-connect-hint");
		expect(hint.text()).toBe("Connect GitHub, Notion… to attach from them");
		await hint.trigger("click");
		expect(wrapper.emitted("open-connections")).toHaveLength(1);
	});

	it("shows neither servers nor the hint by default", () => {
		const wrapper = mount(ComposerPlusMenu, { props: { open: true } });
		expect(wrapper.find(".menu-attach-from").exists()).toBe(false);
		expect(wrapper.find(".menu-connect-hint").exists()).toBe(false);
	});
});
