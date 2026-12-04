import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { defineComponent } from "vue";

const route = vi.hoisted(() => ({ query: {} }));
const push = vi.hoisted(() => vi.fn());
const showSuccess = vi.hoisted(() => vi.fn());

vi.mock("@/api/client", () => {
	const api = {
		connections: {
			list: vi.fn(),
			remove: vi.fn().mockResolvedValue({ success: true }),
			setEnabled: vi.fn().mockResolvedValue({ success: true }),
			getConnectSession: vi.fn(),
		},
		templates: { getAll: vi.fn() },
	};
	return { api, default: api };
});
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ showError: vi.fn(), showSuccess }) }));
vi.mock("vue-router", async (importOriginal) => ({
	...(await importOriginal()),
	useRoute: () => route,
	useRouter: () => ({ replace: vi.fn(), push }),
}));

import api from "@/api/client";
import { useConnectionsStore } from "@/stores/connectionsStore";
import { useTemplateStore } from "@/stores/templateStore";
import { useConnectionsPage } from "./useConnectionsPage";

// get_prompt_templates passes AR's list_prompts rows through: a server prompt is
// renamed "<server>:<name>" and stamped with its server (AR api/prompts.py 486-487).
const githubPrompt = { name: "GitHub:review-pr", original_name: "review-pr", server: "GitHub" };
const catalog = (templates) => ({ templates, categories: [], pinned: [] });

async function mountPage() {
	let page;
	mount(
		defineComponent({
			setup() {
				page = useConnectionsPage();
				return () => null;
			},
		})
	);
	await flushPromises();
	return page;
}

describe("useConnectionsPage keeps the prompt catalog current", () => {
	let templateStore;

	beforeEach(() => {
		setActivePinia(createPinia());
		vi.clearAllMocks();
		api.connections.list.mockResolvedValue({
			connections: [{ server_name: "GitHub", enabled: true, status: "Active", managed: false }],
		});
		templateStore = useTemplateStore();
		// Production: the / menu or the welcome screen loaded the catalog before the change.
		templateStore.templates = [];
	});

	const cases = {
		"a connector's apps added": (page) => page.onConnectorAdded(["GitHub"]),
		"the wizard's add or reconnect": (page) => page.onWizardAdded(),
		"a remove": (page) => {
			page.requestRemove("GitHub");
			return page.confirmRemove();
		},
		"a group remove": (page) => {
			page.requestRemoveGroup("GitHub", ["GitHub"]);
			return page.confirmRemove();
		},
		"an enable or disable": (page) => page.toggleEnabled("GitHub"),
	};

	for (const [change, act] of Object.entries(cases)) {
		it(`re-reads the templates after ${change}`, async () => {
			const page = await mountPage();
			api.templates.getAll.mockResolvedValue(catalog([githubPrompt]));
			await act(page);
			await flushPromises();
			expect(templateStore.templates).toEqual([githubPrompt]);
		});
	}
});

describe("useConnectionsPage add panel", () => {
	const google = { slug: "google-workspace", title: "Google Workspace", apps: [{ app_key: "gmail" }] };
	const entry = (over = {}) => ({ appKey: "gmail", serverName: null, connector: google, ...over });

	// jsdom has no layout, so every element reports no client rects; the browser reports none only
	// for an element that is not rendered. Elements under [data-hidden] stand for the v-show'd view.
	beforeEach(() => {
		vi.spyOn(HTMLElement.prototype, "getClientRects").mockImplementation(function () {
			return this.closest("[data-hidden]") ? [] : [{}];
		});
	});
	afterEach(() => vi.restoreAllMocks());

	beforeEach(() => {
		setActivePinia(createPinia());
		vi.clearAllMocks();
		route.query = {};
		api.connections.list.mockResolvedValue({ connections: [] });
	});

	afterEach(() => {
		document.body.innerHTML = "";
	});

	it("opens on the connector and the app that was chosen", async () => {
		const page = await mountPage();
		page.openAddPanel({ connector: google, chosenAppKey: "gmail" });
		expect(page.addPanel.value).toEqual({ connector: google, chosenAppKey: "gmail", handle: null });
		page.closeAddPanel();
		expect(page.addPanel.value).toBeNull();
	});

	it("an app card opens the panel, or the detail page when the app is already connected", async () => {
		const page = await mountPage();
		page.openApp(entry());
		expect(page.addPanel.value).toMatchObject({ connector: google, chosenAppKey: "gmail" });
		expect(push).not.toHaveBeenCalled();

		page.closeAddPanel();
		page.openApp(entry({ serverName: "Gmail" }));
		expect(page.addPanel.value).toBeNull();
		expect(push).toHaveBeenCalledWith({ name: "connection", params: { server: "Gmail" } });
	});

	it("a locked app still opens the panel, which is where its plan is explained", async () => {
		const page = await mountPage();
		page.openApp(entry({ connector: { ...google, plan_allowed: false }, locked: true }));
		expect(page.addPanel.value.connector.slug).toBe("google-workspace");
	});

	it("closing returns focus to the control that opened the panel", async () => {
		const page = await mountPage();
		const opener = document.body.appendChild(document.createElement("button"));
		opener.focus();
		page.openAddPanel({ connector: google });
		// The panel takes focus on mount (DrawerShell).
		const inside = document.body.appendChild(document.createElement("button"));
		inside.focus();
		await page.closeAddPanel();
		expect(document.activeElement).toBe(opener);
	});

	// Production: "Add to FAC" reloads the list and the catalog while the panel shows Done, and the
	// card then renders its connected face, a different element from the + button that opened it.
	function renderCard(id) {
		document.body.innerHTML = `<div class="connections-settings"><h1>Connections</h1><article data-id="${id}"><button data-test="app-card-action">Add</button></article></div>`;
		return document.querySelector("[data-test=app-card-action]");
	}

	it("closing after an add focuses the card's new control when the opener was replaced", async () => {
		const page = await mountPage();
		const opener = renderCard("google-workspace:gmail");
		opener.focus();
		page.openAddPanel({ connector: google, chosenAppKey: "gmail" });
		const replacement = document.createElement("button");
		replacement.setAttribute("data-test", "app-card-action");
		opener.replaceWith(replacement);
		await page.closeAddPanel();
		expect(document.activeElement).toBe(replacement);
	});

	it("closing after the group's last add focuses the group's header control", async () => {
		const page = await mountPage();
		// Production: the group's Add an app button goes once its last app is connected.
		document.body.innerHTML =
			'<div class="connections-settings"><h1>Connections</h1><section data-slug="google-workspace"><header><button id="menu">⋯</button></header></section><button id="add">Add an app</button></div>';
		const add = document.getElementById("add");
		add.focus();
		page.openAddPanel({ connector: google });
		add.remove();
		await page.closeAddPanel();
		expect(document.activeElement).toBe(document.getElementById("menu"));
	});

	it("closing skips a group header that sits in the hidden view and takes the page heading", async () => {
		const page = await mountPage();
		// Production: a resumed sign-in that added 2+ apps builds the group in the Connected view,
		// which is display: none while Browse is the view shown.
		document.body.innerHTML =
			'<div class="connections-settings"><h1>Connections</h1><div data-hidden><section data-slug="google-workspace"><header><button id="menu">⋯</button></header></section></div></div>';
		page.openAddPanel({ connector: google, handle: "h1" });
		await page.closeAddPanel();
		expect(document.activeElement).toBe(document.querySelector("h1"));
	});

	it("closing a resumed sign-in's panel, which had no opener, focuses the page heading", async () => {
		const page = await mountPage();
		renderCard("x:y");
		page.openAddPanel({ connector: google, handle: "h1" });
		await page.closeAddPanel();
		expect(document.activeElement).toBe(document.querySelector("h1"));
	});

	it("an addition does not raise a second toast over the Done step", async () => {
		const page = await mountPage();
		page.openAddPanel({ connector: google, chosenAppKey: "gmail" });
		await page.onConnectorAdded(["Gmail"]);
		expect(showSuccess).not.toHaveBeenCalled();
	});

	it("closing without a known opener leaves focus alone instead of throwing", async () => {
		// Safari does not focus a clicked button, so the opener can be <body>.
		const page = await mountPage();
		page.openAddPanel({ connector: google });
		await expect(page.closeAddPanel()).resolves.toBeUndefined();
	});

	it("a resumed sign-in opens the panel on review before the catalog loads", async () => {
		// AR's callback returns to ?connect=<handle>; the catalog request has not answered yet.
		route.query = { connect: "h1" };
		api.connections.getConnectSession.mockResolvedValue({ status: "Authorized", connector: "google-workspace" });
		const page = await mountPage();
		expect(useConnectionsStore().connectors).toEqual([]);
		expect(page.addPanel.value.handle).toBe("h1");
		expect(page.panelConnector.value.apps).toEqual([]);
		// Once the catalog answers, the panel reads the connector from it.
		useConnectionsStore().connectors = [google];
		expect(page.panelConnector.value.apps).toHaveLength(1);
	});

	it("an addition keeps the panel open on its Done step and re-reads the list", async () => {
		const page = await mountPage();
		page.openAddPanel({ connector: google, chosenAppKey: "gmail" });
		api.connections.list.mockResolvedValue({ connections: [{ server_name: "Gmail", status: "Active" }] });
		await page.onConnectorAdded(["Gmail"]);
		expect(page.addPanel.value).toMatchObject({ connector: google, chosenAppKey: "gmail" });
		expect(page.connections.value.map((c) => c.server_name)).toEqual(["Gmail"]);
	});

	it("Start a conversation closes the panel and opens a new chat with the question waiting", async () => {
		const page = await mountPage();
		page.openAddPanel({ connector: google, chosenAppKey: "gmail" });
		await page.startConversation("Summarise my unread email from today");
		expect(page.addPanel.value).toBeNull();
		// usePromptFromRoute puts ?prompt= in a new chat's composer, unsent.
		expect(push).toHaveBeenCalledWith({ path: "/chat", query: { prompt: "Summarise my unread email from today" } });
	});
});
