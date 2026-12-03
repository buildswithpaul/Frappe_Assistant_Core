import { afterEach, describe, expect, it, vi } from "vitest";
import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { routerKey } from "vue-router";
import { setSiteLogo } from "@/utils/siteLogo";
import ConnectionCard from "./ConnectionCard.vue";

// frappe-ui's menu asks for the router only to follow an item's `route`; these items have none.
const mountCard = (props) =>
	mount(ConnectionCard, { props, attachTo: document.body, global: { provide: { [routerKey]: null } } });
const card = (connection) => mountCard({ connection });

// The ⋯ menu is frappe-ui's Dropdown, which renders its items in a portal on the body.
const menuItems = () => [...document.querySelectorAll('[role="menuitem"]')];
const menuLabels = () => menuItems().map((item) => item.textContent.trim());
const openMenu = (w) => w.find('[data-test="row-menu-trigger"]').trigger("click");
async function pick(w, label) {
	await openMenu(w);
	menuItems()
		.find((item) => item.textContent.trim() === label)
		.click();
	await flushPromises();
}
// Each row event and the menu item that sends it.
const LABELS = { toggle: "Disable", edit: "Edit", remove: "Remove", test: "Test" };

// Hooks run last-registered first: unmount each card, then clear what its portal left behind.
afterEach(() => document.body.replaceChildren());
enableAutoUnmount(afterEach);

// Shape of an AR User MCP Server row (assistant_runtime ar_user_mcp_server.json:
// status options at line 109, count fields at lines 323-341).
const ACME = {
	server_name: "Acme",
	endpoint_url: "https://acme.example/mcp",
	auth_type: "MCPOAuth",
	status: "Active",
	// AR sends a bool: assistant_runtime/api/users/mcp_servers.py:355.
	enabled: true,
	tool_count: 12,
	skill_count: 0,
	prompt_count: 2,
	resource_count: null,
};

describe("ConnectionCard status", () => {
	it("marks an active connection active", () => {
		const w = card(ACME);
		expect(w.find('[data-test="status"]').classes()).toContain("is-active");
	});

	it("marks an errored connection errored", () => {
		const w = card({ ...ACME, status: "Error" });
		expect(w.find('[data-test="status"]').classes()).toContain("is-error");
	});

	it("gives Token Expired its own badge, not the neutral one", () => {
		// AR sets this status when a refresh fails. Under is-neutral it reads
		// as "switched off" rather than "this needs you", which is the opposite
		// of what it means.
		const w = card({ ...ACME, status: "Token Expired" });
		const classes = w.find('[data-test="status"]').classes();
		expect(classes).toContain("is-token-expired");
		expect(classes).not.toContain("is-neutral");
	});

	it("leaves Inactive on the neutral badge", () => {
		const w = card({ ...ACME, status: "Inactive" });
		expect(w.find('[data-test="status"]').classes()).toContain("is-neutral");
	});
});

describe("ConnectionCard reconnect action", () => {
	it("offers Reconnect only when the token expired", () => {
		expect(card(ACME).find('[data-test="reconnect"]').exists()).toBe(false);
		expect(
			card({ ...ACME, status: "Token Expired" }).find('[data-test="reconnect"]').exists()
		).toBe(true);
	});

	it("emits reconnect with the server name", async () => {
		const w = card({ ...ACME, status: "Token Expired" });
		await w.find('[data-test="reconnect"]').trigger("click");
		expect(w.emitted("reconnect")[0]).toEqual(["Acme"]);
	});

	it("never offers Reconnect on the managed connection", () => {
		// The managed row keeps its Frappe-specific OAuth path and refreshes
		// itself, so a reconnect would offer a fix to a problem it cannot have.
		const w = card({
			server_name: "Main Frappe Site",
			status: "Token Expired",
			managed: true,
		});
		expect(w.find('[data-test="reconnect"]').exists()).toBe(false);
	});
});

describe("ConnectionCard edit affordance", () => {
	// The edit form asks for an endpoint and an authentication type. A
	// wizard-built connection discovered both, its auth_type is not one of the
	// form's options (so the field renders blank), and its tokens belong to the
	// endpoint that issued them — the form can only offer to break it.
	it.each(["APIKey", "None"])("offers Edit for a hand-entered %s connection", async (authType) => {
		await openMenu(card({ ...ACME, auth_type: authType }));
		expect(menuLabels()).toContain("Edit");
	});

	it("withholds Edit from a connection the wizard built", async () => {
		await openMenu(card({ ...ACME, auth_type: "MCPOAuth" }));
		expect(menuLabels()).toEqual(["Disable", "Remove", "Test"]);
	});

	it("still offers Test and the detail view on a wizard-built connection", async () => {
		const w = card({ ...ACME, auth_type: "MCPOAuth" });
		expect(w.find('[data-test="open"]').exists()).toBe(true);
		await openMenu(w);
		expect(menuLabels()).toContain("Test");
	});
});

describe("ConnectionCard rich row", () => {
	it("shows the host and the connector's logo from the icon it is given", () => {
		const w = mountCard({ connection: { ...ACME, connector: "acme" }, icon: "https://x.example/a.svg" });
		expect(w.find('[data-test="logo-image"]').attributes("src")).toBe("https://x.example/a.svg");
		expect(w.find(".connection-row__host").text()).toBe("acme.example");
	});

	it("gives a row with no icon the letter avatar", () => {
		const w = card(ACME);
		expect(w.find('[data-test="logo-image"]').exists()).toBe(false);
		expect(w.find('[data-test="logo-letter"]').text()).toBe("A");
	});

	describe("the managed row's logo is this site's", () => {
		const MAIN = { server_name: "Main Frappe Site", status: "Active", managed: true };
		afterEach(() => setSiteLogo(undefined));

		it("shows the site logo", () => {
			setSiteLogo("https://erp.example.com/files/logo.png");
			const w = card(MAIN);
			expect(w.find('[data-test="logo-image"]').attributes("src")).toBe("https://erp.example.com/files/logo.png");
		});

		it("falls back to the letter when the site has none", () => {
			setSiteLogo(null);
			const w = card(MAIN);
			expect(w.find('[data-test="logo-image"]').exists()).toBe(false);
			expect(w.find('[data-test="logo-letter"]').text()).toBe("M");
		});

		it("leaves a row that is not managed to its own icon", () => {
			setSiteLogo("https://erp.example.com/files/logo.png");
			const w = card(ACME);
			expect(w.find('[data-test="logo-image"]').exists()).toBe(false);
		});
	});

	it("gives the managed row the letter avatar and no Remove", async () => {
		const w = card({ server_name: "Main Frappe Site", status: "Active", managed: true });
		expect(w.find('[data-test="logo-letter"]').exists()).toBe(true);
		await openMenu(w);
		expect(menuLabels()).not.toContain("Remove");
	});

	it.each([
		[{}, "Connected"],
		[{ status: "Token Expired" }, "Sign-in expired"],
		[{ enabled: false }, "Disabled"],
		// A disabled row is Disabled whatever its status says.
		[{ enabled: false, status: "Token Expired" }, "Disabled"],
	])("health chip for %j reads %s", (extra, label) => {
		expect(card({ ...ACME, ...extra }).find('[data-test="status"]').text()).toBe(label);
	});

	it("lists the measured counts, leaving out measured zeros and unmeasured kinds", () => {
		expect(card(ACME).find('[data-test="counts"]').text()).toBe("12 tools2 prompts");
	});

	it("keeps 'not measured yet' when AR sent the fields as null", () => {
		const w = card({ ...ACME, tool_count: null, prompt_count: null });
		expect(w.find('[data-test="counts"]').text()).toBe("not measured yet");
	});

	it("hides counts when an older AR sends no count fields", () => {
		const { tool_count, skill_count, prompt_count, resource_count, ...older } = ACME;
		expect(card(older).find('[data-test="counts"]').exists()).toBe(false);
	});
});

describe("ConnectionCard opening the detail page", () => {
	const expired = { ...ACME, status: "Token Expired" };

	it("opens from a click on the row", async () => {
		const w = card(ACME);
		await w.find('[data-test="connection-card"]').trigger("click");
		expect(w.emitted("open")).toEqual([["Acme"]]);
	});

	it("opens once from the name button, which is the keyboard route", async () => {
		const w = card(ACME);
		expect(w.find('[data-test="open"]').element.tagName).toBe("BUTTON");
		await w.find('[data-test="open"]').trigger("click");
		expect(w.emitted("open")).toHaveLength(1);
	});

	it("does not open when the click ends a text selection", async () => {
		const w = card(ACME);
		const spy = vi.spyOn(window, "getSelection").mockReturnValue({ toString: () => "acme.example" });
		await w.find('[data-test="connection-card"]').trigger("click");
		spy.mockRestore();
		expect(w.emitted("open")).toBeUndefined();
	});

	it("Reconnect reconnects without also opening the detail page", async () => {
		const w = card(expired);
		await w.find('[data-test="reconnect"]').trigger("click");
		expect(w.emitted("reconnect")).toHaveLength(1);
		expect(w.emitted("open")).toBeUndefined();
	});

	it("Test, Disable and Remove do not open the detail page either", async () => {
		const w = card(ACME);
		for (const label of ["Test", "Disable", "Remove"]) await pick(w, label);
		expect(w.emitted("test")).toHaveLength(1);
		expect(w.emitted("open")).toBeUndefined();
	});

	it("nests no interactive element inside another", () => {
		const w = card(expired);
		expect(w.findAll("button button, a button, button a")).toHaveLength(0);
	});
});

describe("ConnectionCard compact (inside a connector group)", () => {
	const compact = (extra = {}) => mountCard({ connection: { ...ACME, ...extra }, compact: true });

	it("hides the hostname, shows the status dot and the tool count", () => {
		const w = compact();
		expect(w.find(".connection-row__host").exists()).toBe(false);
		expect(w.find(".connection-row__dot").exists()).toBe(true);
		expect(w.find('[data-test="tool-count"]').text()).toBe("12 tools");
	});

	it("keeps the standalone row's hostname, with the same menu", () => {
		const w = card(ACME);
		expect(w.find(".connection-row__host").text()).toBe("acme.example");
		expect(w.find('[data-test="row-menu-trigger"]').exists()).toBe(true);
	});

	it.each(["toggle", "remove", "test"])("menu %s emits the row's event, with the server name", async (key) => {
		const w = compact();
		await pick(w, LABELS[key]);
		expect(w.emitted(key)).toEqual([["Acme"]]);
		expect(w.emitted("open")).toBeUndefined();
	});

	it("the menu offers Edit for a hand-entered row and emits edit", async () => {
		const w = compact({ auth_type: "APIKey" });
		await pick(w, LABELS.edit);
		expect(w.emitted("edit")).toEqual([["Acme"]]);
	});

	it("the menu withholds Edit from a wizard-built row", async () => {
		await openMenu(compact());
		expect(menuLabels()).not.toContain("Edit");
	});

	it("labels the toggle Enable on a disabled row", async () => {
		await openMenu(compact({ enabled: false }));
		expect(menuLabels()[0]).toBe("Enable");
	});
});

describe("ConnectionCard as a card with a switch and a menu", () => {
	it("a connection needing sign-in shows its fix as the primary action", () => {
		// AR marks a row Token Expired when its token refresh fails (connectionStatus.needsReauth).
		const w = card({ ...ACME, status: "Token Expired" });
		const fix = w.findComponent('[data-test="reconnect"]');
		expect(fix.text()).toBe("Sign in again");
		expect(fix.props("variant")).toBe("solid");
		expect(w.find('[data-test="connection-card"]').classes()).toContain("needs-attention");
		// The fix stands where the switch would: a broken sign-in has nothing to switch on.
		expect(w.find('[data-test="enabled-switch"]').exists()).toBe(false);
	});

	it("a healthy connection has a switch, a menu and a chevron, and no fix", () => {
		const w = card(ACME);
		expect(w.find('[data-test="reconnect"]').exists()).toBe(false);
		expect(w.find('[data-test="connection-card"]').classes()).not.toContain("needs-attention");
		expect(w.find('[data-test="enabled-switch"]').attributes("aria-checked")).toBe("true");
		expect(w.find('[data-test="row-menu-trigger"]').exists()).toBe(true);
		expect(w.find('[data-test="chevron"]').exists()).toBe(true);
	});

	it("the switch toggles the connection without opening it", async () => {
		const w = card({ ...ACME, enabled: false });
		const toggle = w.find('[data-test="enabled-switch"]');
		expect(toggle.attributes("aria-checked")).toBe("false");
		expect(toggle.attributes("aria-label")).toBe("Use Acme");
		await toggle.trigger("click");
		expect(w.emitted("toggle")).toEqual([["Acme"]]);
		expect(w.emitted("open")).toBeUndefined();
	});

	it("the row menu still offers Disable, Edit, Remove and Test", async () => {
		const w = card({ ...ACME, auth_type: "APIKey" });
		await openMenu(w);
		expect(menuLabels()).toEqual(["Disable", "Edit", "Remove", "Test"]);
	});

	it("shows the app's logo, falling back to its connector's", () => {
		const w = mountCard({ connection: ACME, icon: "https://x.example/app.png", fallbackIcon: "https://x.example/c.svg" });
		const logo = w.findComponent({ name: "ConnectorLogo" });
		expect(logo.props()).toMatchObject({ icon: "https://x.example/app.png", fallbackIcon: "https://x.example/c.svg" });
		expect(w.find('[data-test="logo-image"]').attributes("src")).toBe("https://x.example/app.png");
	});

	it("keeps its logo inside a connector group", () => {
		const w = mountCard({ connection: ACME, compact: true, icon: "https://x.example/app.png" });
		expect(w.find('[data-test="logo-image"]').attributes("src")).toBe("https://x.example/app.png");
	});

	it("gives the managed row no switch, since it is always on", () => {
		const w = card({ server_name: "Main Frappe Site", status: "Active", managed: true });
		expect(w.find('[data-test="enabled-switch"]').exists()).toBe(false);
		expect(w.text()).toContain("Always on");
	});
});
