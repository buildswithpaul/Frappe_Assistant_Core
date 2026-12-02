import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { enableAutoUnmount, mount, flushPromises } from "@vue/test-utils";
import { setActivePinia, createPinia } from "pinia";
import ConnectionsSettings from "@/components/settings/ConnectionsSettings.vue";
import ConnectionForm from "@/components/settings/connections/ConnectionForm.vue";
import ConnectionCard from "@/components/settings/connections/ConnectionCard.vue";
import ExternalClientsPanel from "@/components/settings/connections/ExternalClientsPanel.vue";
import { useConnectionsStore } from "@/stores/connectionsStore";
import realRouter from "@/router";

vi.mock("@/api/client", () => {
	const api = {
		connections: {
			list: vi.fn(),
			add: vi.fn().mockResolvedValue({ success: true }),
			remove: vi.fn().mockResolvedValue({ success: true }),
			setEnabled: vi.fn().mockResolvedValue({ success: true }),
			test: vi.fn().mockResolvedValue({ success: true, tools: ["a"], tool_count: 1 }),
			listConnectors: vi.fn().mockResolvedValue({ supported: false, connectors: [] }),
		},
	};
	// The page imports the default export, connectionsStore the named one; they
	// are the same object in api/client.js.
	return { api, default: api };
});

// ConnectionsSettings now reads the ?connect= deep link on mount (Part 4 task
// 10 wires ConnectWizard in), so it needs a router even in tests that never
// touch that path.
const push = vi.fn();
vi.mock("vue-router", async (importOriginal) => ({
	...(await importOriginal()),
	useRoute: () => ({ query: {} }),
	useRouter: () => ({ replace: vi.fn(), push }),
}));

import api from "@/api/client";

// A row's ⋯ menu is frappe-ui's Dropdown: its items render in a portal on the body, and opening
// it needs the page in the document.
async function pickFromRowMenu(card, label) {
	await card.find('[data-test="row-menu-trigger"]').trigger("click");
	[...document.querySelectorAll('[role="menuitem"]')].find((item) => item.textContent.trim() === label).click();
	await flushPromises();
}
const mountAttached = () => mount(ConnectionsSettings, { attachTo: document.body });

// Hooks run last-registered first: unmount each page, then clear what its portals left behind.
afterEach(() => document.body.replaceChildren());
enableAutoUnmount(afterEach);

const rows = [
	{ server_name: "Main Frappe Site", managed: true, status: "Active" },
	{ server_name: "Acme CRM", managed: false, status: "Active", auth_type: "APIKey" },
];

describe("ConnectionsSettings", () => {
	beforeEach(() => {
		setActivePinia(createPinia());
		vi.clearAllMocks();
	});

	it("loads connections on mount", async () => {
		api.connections.list.mockResolvedValue({ connections: rows, ar_unreachable: false });
		const w = mount(ConnectionsSettings);
		await flushPromises();
		expect(api.connections.list).toHaveBeenCalled();
		expect(w.findAll('[data-test="connection-card"]')).toHaveLength(2);
	});

	it("distinguishes AR unreachable from having no connections", async () => {
		api.connections.list.mockResolvedValue({ connections: [], ar_unreachable: true });
		const w = mount(ConnectionsSettings);
		await flushPromises();
		expect(w.text()).toMatch(/couldn't reach|unavailable/i);
		expect(w.text()).not.toMatch(/no connections yet/i);
	});

	it("shows an empty state when there are genuinely none", async () => {
		api.connections.list.mockResolvedValue({ connections: [], ar_unreachable: false });
		const w = mount(ConnectionsSettings);
		await flushPromises();
		expect(w.text()).toMatch(/nothing connected yet/i);
	});

	it("reloads after a successful removal, once confirmed", async () => {
		api.connections.list.mockResolvedValue({ connections: rows, ar_unreachable: false });
		const w = mountAttached();
		await flushPromises();

		const cards = w.findAll('[data-test="connection-card"]');
		await pickFromRowMenu(cards[1], "Remove");

		// frappe-ui's Dialog teleports to document.body, so it isn't inside `w`'s own
		// mounted subtree — query the real DOM directly, matching this codebase's
		// established convention for every other Teleported modal's tests.
		expect(api.connections.remove).not.toHaveBeenCalled();
		const confirmButton = document.querySelector('[data-test="confirm-dialog-confirm"]');
		expect(confirmButton).toBeTruthy();
		confirmButton.click();
		await flushPromises();

		expect(api.connections.remove).toHaveBeenCalledWith("Acme CRM");
		expect(api.connections.list).toHaveBeenCalledTimes(2);
	});

	// Regression test for CONTROLLER NOTE requirement 1: ConnectionForm has no
	// self-exclusion for the connection being edited, so the caller must strip
	// it from existingNames or every no-rename edit falsely reads as a dupe.
	it("excludes the connection being edited from existingNames", async () => {
		api.connections.list.mockResolvedValue({ connections: rows, ar_unreachable: false });
		const w = mountAttached();
		await flushPromises();
		await pickFromRowMenu(w.findAll('[data-test="connection-card"]')[1], "Edit");

		const form = w.findComponent(ConnectionForm);
		expect(form.exists()).toBe(true);
		expect(form.props("existingNames")).not.toContain("Acme CRM");
	});

	it("reloads the list after every successful Test, since the probe refreshes counts", async () => {
		api.connections.list.mockResolvedValue({ connections: rows, ar_unreachable: false });
		const w = mount(ConnectionsSettings);
		await flushPromises();
		expect(api.connections.list).toHaveBeenCalledTimes(1);

		await w.findAllComponents(ConnectionCard)[1].vm.$emit("test", "Acme CRM");
		await flushPromises();

		expect(api.connections.test).toHaveBeenCalledWith("Acme CRM");
		expect(api.connections.list).toHaveBeenCalledTimes(2);
	});

	it("opens the detail route for a card, with the server name encoded as one segment", async () => {
		api.connections.list.mockResolvedValue({ connections: rows, ar_unreachable: false });
		const w = mount(ConnectionsSettings);
		await flushPromises();

		await w.findAllComponents(ConnectionCard)[1].vm.$emit("open", "R&D / Notion");

		const target = push.mock.calls[0][0];
		expect(target).toEqual({ name: "connection", params: { server: "R&D / Notion" } });
		// The real route table decides the URL: "/" must be escaped or the name
		// splits into two segments. "&" is legal in a path segment, so vue-router
		// leaves it as is. Resolving the URL back must return the original name.
		const { path } = realRouter.resolve(target);
		expect(path).toBe("/connections/R&D%20%2F%20Notion");
		expect(realRouter.resolve(path).params.server).toBe("R&D / Notion");

		// Non-ASCII names must survive the same round trip.
		const unicode = realRouter.resolve({
			name: "connection",
			params: { server: "Café/日本" },
		});
		expect(unicode.path).not.toContain("/日本");
		expect(realRouter.resolve(unicode.path).params.server).toBe("Café/日本");
	});

	it("keeps the directory in Browse, and your connections above the external clients panel", async () => {
		api.connections.list.mockResolvedValue({ connections: rows, ar_unreachable: false });
		api.connections.listConnectors.mockResolvedValueOnce({
			supported: true,
			connectors: [{ slug: "notion", title: "Notion", plan_allowed: true, apps: [] }],
		});
		const w = mount(ConnectionsSettings);
		await flushPromises();

		const browse = w.find('[data-test="browse-view"]');
		const connected = w.find('[data-test="connected-view"]');
		expect(browse.find('[data-test="catalog"]').exists()).toBe(true);
		const yours = connected.find('[data-test="your-connections"]');
		const panel = connected.findComponent(ExternalClientsPanel);
		const order = (a, b) => a.element.compareDocumentPosition(b.element);
		expect(order(yours, panel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
	});

	it("reads the list from the shared store", async () => {
		api.connections.list.mockResolvedValue({ connections: rows, ar_unreachable: false });
		mount(ConnectionsSettings);
		await flushPromises();
		expect(useConnectionsStore().connections).toEqual(rows);
	});

	it("gathers a multi-app connector under one header with a summary", async () => {
		// Production: AR's connections.list tags each connector row with `connector`.
		const app = (name) => ({ server_name: name, status: "Active", auth_type: "MCPOAuth", connector: "google-workspace" });
		api.connections.list.mockResolvedValue({ connections: [...rows, app("Gmail"), app("Drive")], ar_unreachable: false });
		const w = mount(ConnectionsSettings);
		await flushPromises();
		expect(w.findAll('[data-test="connector-group"]')).toHaveLength(1);
		expect(w.find('[data-test="group-summary"]').text()).toBe("2 apps · one sign-in");
		// Its rows show under the header, with nothing to unfold first.
		expect(w.find('[data-test="group-toggle"]').exists()).toBe(false);
		expect(w.find('[data-test="group-rows"]').findAll('[data-test="connection-card"]')).toHaveLength(2);
		// The standalone rows keep their hostname; the grouped ones show none.
		expect(w.findAll(".connection-row__host")).toHaveLength(2);
		expect(w.find('[data-test="group-rows"]').find(".connection-row__host").exists()).toBe(false);
	});

	it("titles the page once, in its own header", async () => {
		api.connections.list.mockResolvedValue({ connections: rows, ar_unreachable: false });
		const w = mount(ConnectionsSettings);
		await flushPromises();
		const titles = w.findAll("h1");
		expect(titles).toHaveLength(1);
		expect(titles[0].text()).toBe("Connections");
	});
});
