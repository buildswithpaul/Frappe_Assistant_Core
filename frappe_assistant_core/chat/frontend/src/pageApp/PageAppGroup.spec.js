import { flushPromises, mount } from "@vue/test-utils";
import { computed, ref } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// get_page's response per page name (api/fac_page.py get_page).
const getPage = vi.fn();
vi.mock("@/api/domains/facPage", () => ({ facPage: { getPage: (...a) => getPage(...a) } }));
vi.mock("@/api/_core", async (actual) => ({ ...(await actual()), baseCall: vi.fn(), getCall: vi.fn() }));
vi.mock("@/composables/usePwaInstall", () => ({
	isStandalone: () => false,
	usePwaInstall: () => ({ canInstall: computed(() => false), needsInstructions: computed(() => false), promptInstall: vi.fn() }),
}));

import PageView from "@/components/chat/pages/PageView.vue";
import { usePagePanel } from "@/composables/usePagePanel";
import PageApp from "./PageApp.vue";

// window.fac_page_app for a group (chat/page_app/renderer.py _group_shell): only the viewer's pages.
const GROUP = {
	kind: "group",
	name: "sales",
	title: "Sales",
	user: "avery@example.com",
	theme: "light",
	pages: [
		{ name: "pipeline", title: "Pipeline" },
		{ name: "customers", title: "Customers" },
	],
};

// One mk-section per page: each is one slide when presented (utils/pagePresent.js).
const page = (title) => ({ title, html: `<section class="mk-section" data-title="${title}">${title}</section>`, script: "", style: "", draft: false, visibility: "Shared", runs_in: "realm", owner_is_me: false });

let wrapper;
async function mountApp(boot = GROUP) {
	wrapper = mount(PageApp, { props: { boot }, attachTo: document.body });
	await flushPromises();
	return wrapper;
}
const tabs = (w) => w.findAll("[data-test=page-app-tab]");

beforeEach(() => {
	document.cookie = `user_id=${encodeURIComponent(GROUP.user)}; path=/`;
	window.history.replaceState(null, "", "/fac-app/group/sales/app");
	getPage.mockReset().mockImplementation((name) => Promise.resolve(page(name === "pipeline" ? "Pipeline" : "Customers")));
});
afterEach(() => {
	wrapper?.unmount();
	usePagePanel().close();
});

describe("PageApp as a group", () => {
	it("shows a tab per page in order and opens the first", async () => {
		const w = await mountApp();
		expect(tabs(w).map((t) => t.text())).toEqual(["Pipeline", "Customers"]);
		expect(tabs(w)[0].attributes("aria-selected")).toBe("true");
		expect(getPage).toHaveBeenCalledWith("pipeline");
		expect(w.findComponent(PageView).props("pageName")).toBe("pipeline");
		expect(w.find(".page-app-title").text()).toBe("Sales");
	});

	it("selecting a tab opens that page and puts it in the hash", async () => {
		const w = await mountApp();
		await tabs(w)[1].trigger("click");
		await flushPromises();
		expect(window.location.hash).toBe("#customers");
		expect(tabs(w)[1].attributes("aria-selected")).toBe("true");
		expect(w.findComponent(PageView).props("pageName")).toBe("customers");
	});

	it("the hash opens its tab on load", async () => {
		window.history.replaceState(null, "", "/fac-app/group/sales/app#customers");
		const w = await mountApp();
		expect(tabs(w)[1].attributes("aria-selected")).toBe("true");
		expect(getPage).toHaveBeenCalledTimes(1);
		expect(getPage).toHaveBeenCalledWith("customers");
	});

	it("an unknown hash opens the first tab", async () => {
		window.history.replaceState(null, "", "/fac-app/group/sales/app#secret-margins");
		await mountApp();
		expect(getPage).toHaveBeenCalledTimes(1);
		expect(getPage).toHaveBeenCalledWith("pipeline");
	});

	it("a group with one page shows no tabs and the group's title", async () => {
		const w = await mountApp({ ...GROUP, pages: [GROUP.pages[0]] });
		expect(tabs(w)).toHaveLength(0);
		expect(w.find(".page-app-title").text()).toBe("Sales");
		expect(w.findComponent(PageView).exists()).toBe(true);
	});

	it("a refused tab says so in that tab only", async () => {
		getPage.mockImplementation((name) =>
			name === "customers"
				? Promise.reject(Object.assign(new Error("Not permitted"), { status: 403 }))
				: Promise.resolve(page("Pipeline"))
		);
		const w = await mountApp();
		await tabs(w)[1].trigger("click");
		await flushPromises();
		expect(w.text()).toContain("no longer available");
		await tabs(w)[0].trigger("click");
		await flushPromises();
		expect(w.text()).not.toContain("no longer available");
		expect(w.findComponent(PageView).exists()).toBe(true);
	});

	it("present runs on into the next tab", async () => {
		const w = await mountApp();
		const where = () => document.querySelector(".fac-present-bar .fac-present-where")?.textContent;
		await w.find("[data-test=page-app-present]").trigger("click");
		await flushPromises();
		expect(where()).toBe("Pipeline · 1 of 1");
		document.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight" }));
		await flushPromises();
		await flushPromises();
		expect(tabs(w)[1].attributes("aria-selected")).toBe("true");
		expect(where()).toBe("Customers · 1 of 1");
		document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
		await flushPromises();
		expect(document.querySelector(".fac-present-bar")).toBeNull();
		expect(tabs(w)[1].attributes("aria-selected")).toBe("true");
	});

	// Android's back gesture and Alt+Left change the hash; the deck must not go on over another page.
	it("going back while presenting stops Present", async () => {
		const w = await mountApp();
		await tabs(w)[1].trigger("click");
		await flushPromises();
		await w.find("[data-test=page-app-present]").trigger("click");
		await flushPromises();
		expect(document.querySelector(".fac-present-bar")).not.toBeNull();
		window.history.replaceState(null, "", "/fac-app/group/sales/app#pipeline");
		window.dispatchEvent(new HashChangeEvent("hashchange"));
		await flushPromises();
		expect(document.querySelector(".fac-present-bar")).toBeNull();
		expect(tabs(w)[0].attributes("aria-selected")).toBe("true");
	});

	it("signing in again comes back to the same tab", async () => {
		const assign = vi.fn();
		vi.stubGlobal("location", { pathname: "/fac-app/group/sales/app", hash: "#customers", assign });
		getPage.mockRejectedValue(Object.assign(new Error("Your session has expired."), { status: 401 }));
		await mountApp();
		expect(assign).toHaveBeenCalledWith("/login?redirect-to=%2Ffac-app%2Fgroup%2Fsales%2Fapp%23customers");
		vi.unstubAllGlobals();
	});
});

describe("Ask FACO in a group app", () => {
	const ask = (w) => w.find("[data-test=page-app-ask]");

	it("opens the chat about the tab on screen for a viewer who can chat", async () => {
		const open = vi.spyOn(window, "open").mockImplementation(() => null);
		const w = await mountApp({ ...GROUP, can_chat: true });
		await tabs(w)[1].trigger("click");
		await flushPromises();
		await ask(w).trigger("click");
		expect(open).toHaveBeenCalledTimes(1);
		const [url, target, features] = open.mock.calls[0];
		expect([target, features]).toEqual(["_blank", "noopener"]);
		const parsed = new URL(url, window.location.origin);
		expect(parsed.pathname).toBe("/copilot/chat");
		expect(parsed.searchParams.get("prompt")).toBe("About the page “Customers” (customers): ");
		expect(parsed.searchParams.get("page")).toBe("customers");
		open.mockRestore();
	});

	it("shows no button to a viewer who cannot chat", async () => {
		const w = await mountApp({ ...GROUP, can_chat: false });
		expect(ask(w).exists()).toBe(false);
	});

	it("shows no button in a single page's app", async () => {
		const w = await mountApp({ kind: "page", name: "pipeline", user: GROUP.user, theme: "light", can_chat: true });
		expect(ask(w).exists()).toBe(false);
	});
});
