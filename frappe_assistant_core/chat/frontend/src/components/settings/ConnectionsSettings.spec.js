import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const list = vi.fn();
const listConnectors = vi.fn();
const getConnectSession = vi.fn();
const commitConnect = vi.fn();
const replace = vi.fn();
const push = vi.fn();
const flowStatus = vi.fn();
const user = { mcpEndpointUrl: "", isAdmin: false, registrationStatus: "ready" };
const route = { query: {} };

vi.mock("@/api/client", () => {
	const api = {
		connections: {
			list: (...a) => list(...a),
			add: vi.fn(),
			remove: vi.fn(),
			setEnabled: vi.fn(),
			test: vi.fn(),
			setToolVisibility: vi.fn(),
			beginConnect: vi.fn(),
			getConnectSession: (...a) => getConnectSession(...a),
			listConnectors: (...a) => listConnectors(...a),
			beginConnectorConnect: vi.fn(),
			commitConnect: (...a) => commitConnect(...a),
			// A drawer unmounted with an open session abandons it (ConnectorDrawer onBeforeUnmount).
			abandonConnect: vi.fn().mockResolvedValue({}),
			beginReauth: vi.fn(),
		},
		flow: { getStatus: (...a) => flowStatus(...a) },
		billing: { getDashboard: vi.fn().mockResolvedValue({}) },
	};
	// ConnectionsSettings imports the default export; ConnectWizard imports
	// the named one. They are the same object in api/client.js.
	return { api, default: api };
});
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({ showError: vi.fn(), showSuccess: vi.fn() }),
}));
vi.mock("@/stores/userStore", () => ({
	useUserStore: () => user,
}));
vi.mock("vue-router", () => ({
	useRoute: () => route,
	useRouter: () => ({ replace, push }),
}));

import ConnectionsSettings from "@/components/settings/ConnectionsSettings.vue";
import { FUI_SCOPE } from "@/constants/frappeUiScope";
import ConnectionsView from "@/views/ConnectionsView.vue";
import { resetFlowStatus } from "@/composables/useFlowStatus";
import { useConnectionsStore } from "@/stores/connectionsStore";

// FAC chat/api/connectors.py:32 wraps AR's catalog._listing items (assistant_runtime
// agent/connectors/catalog.py:75-91); a connection row is AR's list_connections row
// with `managed` coerced (chat/api/connections.py:49).
const catalog = (connectors) => ({ supported: true, connectors });
const notion = { slug: "notion", title: "Notion", plan_allowed: true, plan_reason: "", icon: null, apps: [] };
const managedRow = { server_name: "Main Frappe Site", managed: true, status: "Active" };
const addedRow = { server_name: "Acme", managed: false, status: "Active", auth_type: "APIKey" };
const view = (w, name) => w.find(`[data-test="${name}-view"]`);
const shown = (wrapper) => wrapper.exists() && wrapper.element.style.display !== "none";
// The header's view switch is frappe-ui's TabButtons; the Connected count sits in its suffix.
const tab = (w, value) => w.find(`[data-slot="tab-button"][data-value="${value}"]`);
const connectedCount = (w) => w.find('[data-test="connected-count"]');
// A row's ⋯ menu is frappe-ui's Dropdown, which renders its items in a portal on the body.
async function pickFromRowMenu(w, label) {
	await w.find('[data-test="row-menu-trigger"]').trigger("click");
	[...document.querySelectorAll('[role="menuitem"]')].find((item) => item.textContent.trim() === label).click();
	await flushPromises();
}

const mountSettings = () =>
	mount(ConnectionsSettings, {
		attachTo: document.body,
		global: {
			stubs: {
				ConnectWizard: true,
				ConfirmDialog: true,
				ExternalClientsPanel: true,
			},
		},
	});

// The header listens for "/" on the document, so a page left mounted would answer for the next test.
enableAutoUnmount(afterEach);

beforeEach(() => {
	document.body.innerHTML = "";
	document.body.style.overflow = "";
	push.mockReset();
	listConnectors.mockReset().mockResolvedValue({ supported: false, connectors: [] });
	getConnectSession.mockReset().mockResolvedValue({ status: "Awaiting Auth", connector: null });
});

describe("ConnectionsSettings Flow row", () => {
	const mountAs = async (isAdmin) => {
		setActivePinia(createPinia());
		resetFlowStatus();
		user.isAdmin = isAdmin;
		list.mockReset().mockResolvedValue({ connections: [addedRow] });
		flowStatus.mockReset().mockResolvedValue({ flow: true, registered: true, using_fac_cloud: false });
		const w = mountSettings();
		await flushPromises();
		return w;
	};
	afterEach(() => {
		user.isAdmin = false;
		resetFlowStatus();
	});

	it("puts Flow above both views, under its own heading", async () => {
		const w = await mountAs(true);
		const section = w.get('[data-test="on-this-site"]');
		expect(shown(section)).toBe(true);
		expect(section.find('[data-test="flow-row"]').exists()).toBe(true);
		// Not inside either view, so it shows whichever one the page opens on.
		expect(w.get('[data-test="connected-view"]').find('[data-test="flow-row"]').exists()).toBe(false);
		expect(w.html().indexOf("on-this-site")).toBeLessThan(w.html().indexOf("connected-view"));
		expect(w.get('[data-test="connected-view"]').text()).toContain("Your apps");
	});

	it("shows neither heading to someone who is not an admin", async () => {
		const w = await mountAs(false);
		expect(shown(w.get('[data-test="on-this-site"]'))).toBe(false);
		expect(w.get('[data-test="connected-view"]').text()).not.toContain("Your apps");
		expect(flowStatus).not.toHaveBeenCalled();
	});
});

describe("ConnectionsSettings add path", () => {
	beforeEach(() => {
		setActivePinia(createPinia());
		list.mockReset().mockResolvedValue({ connections: [] });
		replace.mockReset();
		route.query = {};
	});

	it("the Custom URL tile opens the wizard, not the form", async () => {
		listConnectors.mockResolvedValue(catalog([notion]));
		const w = mountSettings();
		await flushPromises();
		await w.find('[data-test="custom-url"]').trigger("click");
		expect(w.findComponent({ name: "ConnectWizard" }).exists()).toBe(true);
		expect(w.find(".connection-form").exists()).toBe(false);
	});

	it("keeps no header button for a custom connection", async () => {
		listConnectors.mockResolvedValue(catalog([notion]));
		const w = mountSettings();
		await flushPromises();
		expect(w.find('[data-test="add-connection"]').exists()).toBe(false);
		expect(w.text()).not.toContain("Add a custom connection");
	});

	it("Edit still opens ConnectionForm, never the wizard", async () => {
		list.mockResolvedValue({
			connections: [
				{ server_name: "Acme", endpoint_url: "https://acme.example/mcp", auth_type: "APIKey", status: "Active" },
			],
		});
		const w = mountSettings();
		await flushPromises();
		await pickFromRowMenu(w, "Edit");
		expect(w.find(".connection-form").exists()).toBe(true);
		expect(w.findComponent({ name: "ConnectWizard" }).exists()).toBe(false);
	});

	it("reloads the list and closes once the wizard reports an addition", async () => {
		const w = mountSettings();
		await flushPromises();
		await w.find('[data-test="custom-url"]').trigger("click");
		list.mockClear();
		w.findComponent({ name: "ConnectWizard" }).vm.$emit("added", "Acme");
		await flushPromises();
		expect(list).toHaveBeenCalled();
	});
});

describe("ConnectionsSettings deep link", () => {
	beforeEach(() => {
		setActivePinia(createPinia());
		list.mockReset().mockResolvedValue({ connections: [] });
		replace.mockReset();
		route.query = {};
	});

	it("reopens the wizard from ?connect= and clears the param", async () => {
		route.query = { connect: "h-1" };
		const w = mountSettings();
		await flushPromises();
		const wizard = w.findComponent({ name: "ConnectWizard" });
		expect(wizard.exists()).toBe(true);
		expect(wizard.props("initialHandle")).toBe("h-1");
		// Left in place, a refresh would try to resume a session already spent.
		expect(replace).toHaveBeenCalled();
		expect(replace.mock.calls[0][0].query.connect).toBeUndefined();
	});
});

describe("ConnectionsSettings catalog", () => {
	beforeEach(() => {
		setActivePinia(createPinia());
		list.mockReset().mockResolvedValue({ connections: [] });
		replace.mockReset();
		route.query = {};
	});

	it("an AR without the catalog shows Connected with no switch, and still a custom URL", async () => {
		// FAC chat/api/connectors.py:30 — an AR or SDK without list_connectors.
		listConnectors.mockResolvedValue({ supported: false, connectors: [] });
		route.query = { view: "browse" };
		const w = mountSettings();
		await flushPromises();
		expect(w.find('[data-test="view-switch"]').exists()).toBe(false);
		expect(view(w, "browse").exists()).toBe(false);
		expect(shown(view(w, "connected"))).toBe(true);
		expect(w.findAll('[data-test="custom-url-card"]')).toHaveLength(1);
		await view(w, "connected").find('[data-test="custom-url"]').trigger("click");
		expect(w.findComponent({ name: "ConnectWizard" }).exists()).toBe(true);
	});

	it("without the catalog the empty state keeps the endpoint text and no Browse button", async () => {
		listConnectors.mockResolvedValue({ supported: false, connectors: [] });
		const w = mountSettings();
		await flushPromises();
		const empty = w.find('[data-test="connected-empty"]');
		expect(empty.text()).toContain("paste an MCP endpoint");
		expect(empty.find('[data-test="empty-browse"]').exists()).toBe(false);
	});

	const googleWorkspace = {
		slug: "google-workspace",
		title: "Google Workspace",
		publisher: "Google",
		plan_allowed: true,
		apps: [{ app_key: "gmail", app_name: "Gmail", state: "available", permissions: [] }],
	};

	// AR's callback redirects every sign-in, connector or not, to ?connect=<handle>; like
	// vue-router, the route reads the new query once replace() resolves.
	const returnFromVendor = () => {
		route.query = { connect: "h-9" };
		replace.mockImplementation(async ({ query }) => {
			route.query = query;
		});
		// AR get_connect_session for a connector sign-in back from the vendor: the session
		// names its connector and each app (connect.py:473-483).
		getConnectSession.mockResolvedValue({
			status: "Authorized",
			connector: "google-workspace",
			apps: [{ app_key: "gmail", app_name: "Gmail", granted: true, missing_scopes: [], tool_count: 5 }],
		});
	};

	it("?connect= for a connector session reopens the panel at review, not the wizard", async () => {
		list.mockResolvedValue({ connections: [addedRow] });
		returnFromVendor();
		listConnectors.mockResolvedValue({ supported: true, connectors: [googleWorkspace] });
		const w = mountSettings();
		await flushPromises();
		expect(w.findComponent({ name: "ConnectWizard" }).exists()).toBe(false);
		const drawer = w.findComponent({ name: "ConnectorDrawer" });
		expect(drawer.props("handle")).toBe("h-9");
		expect(drawer.props("connector").title).toBe("Google Workspace");
		// Straight to review: no app picker, the granted app with its tool count, and Add.
		expect(drawer.find('[data-test="review-step"]').exists()).toBe(true);
		expect(drawer.find('[data-test="app-picker"]').exists()).toBe(false);
		expect(drawer.find('[data-test="review-gmail"]').text()).toContain("5 tools");
		expect(drawer.find('[data-test="add"]').exists()).toBe(true);
		expect(replace.mock.calls[0][0].query.connect).toBeUndefined();
		// The sign-in began on Browse, so the page lands there even for a user whose
		// connections would otherwise default to Connected.
		expect(shown(view(w, "browse"))).toBe(true);
		expect(replace.mock.calls.at(-1)[0].query).toEqual({ view: "browse" });
		w.unmount();
	});

	it("a resumed sign-in opens the panel on review before the catalog loads", async () => {
		list.mockResolvedValue({ connections: [addedRow] });
		returnFromVendor();
		// The catalog request is still in flight when the page resumes the session.
		listConnectors.mockReturnValue(new Promise(() => {}));
		const w = mountSettings();
		await flushPromises();
		const drawer = w.findComponent({ name: "ConnectorDrawer" });
		expect(drawer.props("handle")).toBe("h-9");
		expect(drawer.props("connector").slug).toBe("google-workspace");
		expect(drawer.find('[data-test="review-step"]').exists()).toBe(true);
		expect(drawer.find('[data-test="review-gmail"]').text()).toContain("5 tools");
		w.unmount();
	});

	it("after adding, the panel stays on Done, and Start a conversation opens a chat with the question", async () => {
		list.mockResolvedValue({ connections: [addedRow] });
		returnFromVendor();
		listConnectors.mockResolvedValue({ supported: true, connectors: [googleWorkspace] });
		commitConnect.mockResolvedValue({ mcp_server_names: ["Gmail"] });
		const w = mountSettings();
		await flushPromises();
		await w.find('[data-test="add"]').trigger("click");
		await flushPromises();
		const drawer = w.findComponent({ name: "ConnectorDrawer" });
		expect(drawer.find('[data-test="added"] h3').text()).toBe("Gmail is connected");
		expect(drawer.find('[data-test="try-asking"]').text()).toBe("Summarise my unread email from today");
		await drawer.find('[data-test="start-chat"]').trigger("click");
		await flushPromises();
		expect(w.findComponent({ name: "ConnectorDrawer" }).exists()).toBe(false);
		expect(push).toHaveBeenCalledWith({ path: "/chat", query: { prompt: "Summarise my unread email from today" } });
		w.unmount();
	});

	it("a card opens the panel with its app chosen, and a connected one opens its detail page", async () => {
		listConnectors.mockResolvedValue({ supported: true, connectors: [googleWorkspace] });
		list.mockResolvedValue({ connections: [] });
		route.query = { view: "browse" };
		const w = mountSettings();
		await flushPromises();
		await w.find('[data-test="app-card"] button').trigger("click");
		const drawer = w.findComponent({ name: "ConnectorDrawer" });
		expect(drawer.props("connector").slug).toBe("google-workspace");
		expect(drawer.props("chosenAppKey")).toBe("gmail");
		expect(push).not.toHaveBeenCalled();
		w.unmount();
	});

	it("Escape and the backdrop close the panel and focus returns to the opener", async () => {
		listConnectors.mockResolvedValue({ supported: true, connectors: [googleWorkspace] });
		list.mockResolvedValue({ connections: [] });
		route.query = { view: "browse" };
		const w = mountSettings();
		await flushPromises();
		const opener = w.find('[data-test="app-card"] button');
		opener.element.focus();
		await opener.trigger("click");
		expect(w.findComponent({ name: "ConnectorDrawer" }).exists()).toBe(true);
		expect(document.activeElement).not.toBe(opener.element);

		document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
		await flushPromises();
		expect(w.findComponent({ name: "ConnectorDrawer" }).exists()).toBe(false);
		expect(document.activeElement).toBe(opener.element);

		opener.element.focus();
		await opener.trigger("click");
		await w.find('[data-test="drawer"]').trigger("click");
		await flushPromises();
		expect(w.findComponent({ name: "ConnectorDrawer" }).exists()).toBe(false);
		expect(document.activeElement).toBe(opener.element);
		w.unmount();
	});
});

describe("ConnectionsSettings views", () => {
	beforeEach(() => {
		setActivePinia(createPinia());
		replace.mockReset();
		route.query = {};
		listConnectors.mockResolvedValue(catalog([notion]));
	});

	it("opens on Connected when the user has added a connection", async () => {
		list.mockReset().mockResolvedValue({ connections: [managedRow, addedRow] });
		const w = mountSettings();
		await flushPromises();
		expect(shown(view(w, "connected"))).toBe(true);
		expect(shown(view(w, "browse"))).toBe(false);
		expect(tab(w, "connected").text()).toContain("Connected");
		expect(connectedCount(w).text()).toBe("2");
	});

	it("opens on Browse when only the managed site is connected", async () => {
		// Every FAC Cloud user has the managed row, so it alone cannot mean
		// "has connections": a new user would never see the directory first.
		list.mockReset().mockResolvedValue({ connections: [managedRow] });
		const w = mountSettings();
		await flushPromises();
		expect(shown(view(w, "browse"))).toBe(true);
		expect(shown(view(w, "connected"))).toBe(false);
	});

	it("honours ?view=browse over the default", async () => {
		list.mockReset().mockResolvedValue({ connections: [managedRow, addedRow] });
		route.query = { view: "browse" };
		const w = mountSettings();
		await flushPromises();
		expect(shown(view(w, "browse"))).toBe(true);
	});

	it("switching views keeps the choice in the route query", async () => {
		list.mockReset().mockResolvedValue({ connections: [managedRow, addedRow] });
		const w = mountSettings();
		await flushPromises();
		await tab(w, "browse").trigger("click");
		expect(shown(view(w, "browse"))).toBe(true);
		expect(replace).toHaveBeenLastCalledWith({ query: { view: "browse" } });
	});

	it("an empty Connected view points to Browse, with no MCP wording", async () => {
		// A self-hosted FAC has no managed row, so the list can come back empty.
		list.mockReset().mockResolvedValue({ connections: [] });
		route.query = { view: "connected" };
		const w = mountSettings();
		await flushPromises();
		const empty = w.find('[data-test="connected-empty"]');
		expect(empty.text()).toContain("Nothing connected yet");
		expect(empty.text()).not.toContain("MCP");
		await empty.find('[data-test="empty-browse"]').trigger("click");
		expect(shown(view(w, "browse"))).toBe(true);
	});

	it("keeps the panel for other apps at the foot of Connected's right column", async () => {
		list.mockReset().mockResolvedValue({ connections: [managedRow, addedRow] });
		const w = mountSettings();
		await flushPromises();
		const overview = view(w, "connected").find('[data-test="connected-overview"]');
		const panel = overview.findComponent({ name: "ExternalClientsPanel" });
		expect(panel.exists()).toBe(true);
		expect(overview.element.lastElementChild).toBe(panel.element);
	});
});

describe("ConnectionsSettings view, before and after the page knows", () => {
	beforeEach(() => {
		setActivePinia(createPinia());
		replace.mockReset();
		route.query = {};
	});

	it("shows Connected with no switch while the catalog has not answered", async () => {
		// listConnectors still in flight: an AR without the catalog must not flash a switch.
		listConnectors.mockReturnValue(new Promise(() => {}));
		list.mockReset().mockResolvedValue({ connections: [managedRow] });
		const w = mountSettings();
		await flushPromises();
		expect(w.find('[data-test="view-switch"]').exists()).toBe(false);
		expect(shown(view(w, "connected"))).toBe(true);
		expect(shown(view(w, "browse"))).toBe(false);
	});

	it("leaves the count off until the list has loaded", async () => {
		listConnectors.mockResolvedValue(catalog([notion]));
		list.mockReset().mockReturnValue(new Promise(() => {}));
		const w = mountSettings();
		await flushPromises();
		expect(tab(w, "connected").text()).toBe("Connected");
		expect(connectedCount(w).exists()).toBe(false);
	});

	it("leaves the count off while AR is unreachable, as the list says the connections are unavailable", async () => {
		listConnectors.mockResolvedValue(catalog([notion]));
		// Production: the FAC list endpoint answers ar_unreachable when AR cannot be reached, with no rows.
		list.mockReset().mockResolvedValue({ connections: [], ar_unreachable: true });
		const w = mountSettings();
		await flushPromises();
		expect(connectedCount(w).exists()).toBe(false);
	});

	it("stays on Browse after the user adds a connection from it", async () => {
		listConnectors.mockResolvedValue(catalog([notion]));
		list.mockReset().mockResolvedValue({ connections: [managedRow] });
		const w = mountSettings();
		await flushPromises();
		expect(shown(view(w, "browse"))).toBe(true);
		// A catalog add force-reloads the list once the sign-in is committed.
		list.mockResolvedValue({ connections: [managedRow, addedRow] });
		await useConnectionsStore().load({ force: true });
		await flushPromises();
		expect(shown(view(w, "browse"))).toBe(true);
	});

	it("stays on Connected after the last added connection is removed", async () => {
		listConnectors.mockResolvedValue(catalog([notion]));
		list.mockReset().mockResolvedValue({ connections: [managedRow, addedRow] });
		const w = mountSettings();
		await flushPromises();
		expect(shown(view(w, "connected"))).toBe(true);
		// A remove reloads the list (useConnectionsPage confirmRemove).
		list.mockResolvedValue({ connections: [managedRow] });
		await useConnectionsStore().load({ force: true });
		await flushPromises();
		expect(shown(view(w, "connected"))).toBe(true);
	});
});

describe("ConnectionsSettings reconnect", () => {
	beforeEach(() => {
		setActivePinia(createPinia());
		replace.mockReset();
		route.query = {};
		list.mockReset().mockResolvedValue({
			connections: [
				{
					server_name: "Acme",
					endpoint_url: "https://acme.example/mcp",
					status: "Token Expired",
					auth_type: "MCPOAuth",
				},
			],
		});
	});

	it("offers Reconnect on an expired connection and opens the wizard in reauth mode", async () => {
		const w = mountSettings();
		await flushPromises();
		await w.find('[data-test="reconnect"]').trigger("click");
		const wizard = w.findComponent({ name: "ConnectWizard" });
		expect(wizard.props("reauthServerName")).toBe("Acme");
		expect(wizard.props("initialHandle")).toBe("");
		// No URL is passed: begin_mcp_reauth reads the endpoint off the row, so
		// a reconnect cannot retarget the connection at a different server.
		expect(wizard.props("initialUrl")).toBe("");
	});
});

describe("the Connections page title", () => {
	afterEach(() => {
		delete route.name;
	});

	const mountView = (routerView) =>
		mount(ConnectionsView, {
			global: {
				stubs: {
					NavigationSidebar: true,
					"router-view": routerView,
					ConnectWizard: true,
					ExternalClientsPanel: true,
					ConfirmDialog: true,
				},
			},
		});

	it("test_title_appears_once", async () => {
		list.mockResolvedValue({ connections: [managedRow, addedRow] });
		// router/index.js names the list route "connections"; ConnectionsSettings fills its router-view.
		route.name = "connections";
		const w = mountView(ConnectionsSettings);
		await flushPromises();
		const titles = w.findAll("*").filter((el) => el.element.children.length === 0 && el.text() === "Connections");
		expect(titles).toHaveLength(1);
		expect(titles[0].element.tagName).toBe("H1");
		expect(titles[0].classes()).toContain("connections-header__title");
		expect(w.find(".page-title").exists()).toBe(false);
	});

	it("a connection's own page keeps the title in the bar", async () => {
		// The detail route ("connection") has no header of its own naming the section.
		route.name = "connection";
		const w = mountView({ template: "<div />" });
		await flushPromises();
		expect(w.find(".page-title").text()).toBe("Connections");
	});
});

describe("ConnectionsSettings header and layout", () => {
	const search = (w) => w.find('[data-test="search"]');
	const pressSlash = (target = document.body) => {
		const event = new KeyboardEvent("keydown", { key: "/", bubbles: true, cancelable: true });
		target.dispatchEvent(event);
		return event;
	};

	beforeEach(() => {
		setActivePinia(createPinia());
		replace.mockReset();
		route.query = {};
		listConnectors.mockResolvedValue(catalog([notion]));
		list.mockReset().mockResolvedValue({ connections: [managedRow, addedRow] });
	});

	it("puts the whole page inside the frappe-ui scope", async () => {
		const w = mountSettings();
		await flushPromises();
		expect(w.classes()).toContain(FUI_SCOPE);
		expect(w.find('[data-test="connections-header"]').exists()).toBe(true);
		w.unmount();
	});

	it("the right column sits beside the list from 1100 px", async () => {
		const w = mountSettings();
		await flushPromises();
		const connected = view(w, "connected");
		expect(connected.attributes("data-layout")).toBe("columns");
		const [main, side] = connected.element.children;
		expect(main.querySelector('[data-test="your-connections"]')).not.toBeNull();
		expect(side.tagName).toBe("ASIDE");
		expect(side.dataset.test).toBe("connected-overview");
		// Vitest blanks stylesheets, so the breakpoint is read from the component's own source.
		const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "ConnectionsSettings.vue"), "utf8");
		expect(source).toMatch(
			/@media \(min-width: 1100px\) \{\s*\.connections-columns \{\s*grid-template-columns: minmax\(0, 1fr\) 320px;/
		);
		w.unmount();
	});

	it("the page takes the window's full width, so Browse keeps adding columns", () => {
		const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "ConnectionsSettings.vue"), "utf8");
		const rule = source.match(/\n\.connections-settings \{([^}]*)\}/);
		expect(rule).not.toBeNull();
		expect(rule[1]).toMatch(/width: 100%;/);
		expect(rule[1]).not.toMatch(/max-width/);
	});

	it("search shows on Browse only", async () => {
		const w = mountSettings();
		await flushPromises();
		expect(shown(view(w, "connected"))).toBe(true);
		expect(search(w).exists()).toBe(false);
		await tab(w, "browse").trigger("click");
		expect(shown(view(w, "browse"))).toBe(true);
		expect(search(w).exists()).toBe(true);
		await tab(w, "connected").trigger("click");
		expect(search(w).exists()).toBe(false);
		w.unmount();
	});

	it("what is typed in the search reaches the directory", async () => {
		route.query = { view: "browse" };
		const w = mountSettings();
		await flushPromises();
		await search(w).setValue("notion");
		expect(w.findComponent({ name: "ConnectorCatalog" }).props("query")).toBe("notion");
		w.unmount();
	});

	it("/ focuses the search on Browse, but not while the person is typing elsewhere", async () => {
		route.query = { view: "browse" };
		const w = mountSettings();
		await flushPromises();
		const pressed = pressSlash();
		expect(pressed.defaultPrevented).toBe(true);
		expect(document.activeElement).toBe(search(w).element);

		const other = document.createElement("textarea");
		document.body.appendChild(other);
		other.focus();
		const typed = pressSlash(other);
		expect(typed.defaultPrevented).toBe(false);
		expect(document.activeElement).toBe(other);
		w.unmount();
	});

	it("/ is left alone on Connected", async () => {
		const w = mountSettings();
		await flushPromises();
		const pressed = pressSlash();
		expect(pressed.defaultPrevented).toBe(false);
		expect(document.activeElement).toBe(document.body);
		w.unmount();
	});

	it("Connect by URL in the header opens the wizard", async () => {
		const w = mountSettings();
		await flushPromises();
		await w.find('[data-test="connect-url"]').trigger("click");
		expect(w.findComponent({ name: "ConnectWizard" }).exists()).toBe(true);
		w.unmount();
	});

	it("the search's own clear button empties it and leaves focus in it", async () => {
		route.query = { view: "browse" };
		const w = mountSettings();
		await flushPromises();
		expect(w.find('[data-test="clear-search"]').exists()).toBe(false);
		await search(w).setValue("notion");
		await w.find('[data-test="clear-search"]').trigger("click");
		expect(search(w).element.value).toBe("");
		expect(w.findComponent({ name: "ConnectorCatalog" }).props("query")).toBe("");
		expect(document.activeElement).toBe(search(w).element);
		w.unmount();
	});
});
