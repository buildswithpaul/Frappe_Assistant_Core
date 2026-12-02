import { describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import ConnectionCard from "./ConnectionCard.vue";

const card = (connection) => mount(ConnectionCard, { props: { connection } });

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
	it("offers Edit for a hand-entered connection", () => {
		expect(card({ ...ACME, auth_type: "APIKey" }).find('[data-test="edit"]').exists()).toBe(true);
		expect(card({ ...ACME, auth_type: "None" }).find('[data-test="edit"]').exists()).toBe(true);
	});

	it("withholds Edit from a connection the wizard built", () => {
		expect(card({ ...ACME, auth_type: "MCPOAuth" }).find('[data-test="edit"]').exists()).toBe(
			false
		);
	});

	it("still offers Test and the detail view on a wizard-built connection", () => {
		const w = card({ ...ACME, auth_type: "MCPOAuth" });
		expect(w.find('[data-test="open"]').exists()).toBe(true);
		expect(w.find('[data-test="test"]').exists()).toBe(true);
	});
});

describe("ConnectionCard rich row", () => {
	it("shows the host and the connector's logo from the icon it is given", () => {
		const w = mount(ConnectionCard, {
			props: { connection: { ...ACME, connector: "acme" }, icon: "https://x.example/a.svg" },
		});
		expect(w.find('[data-test="logo-image"]').attributes("src")).toBe("https://x.example/a.svg");
		expect(w.find(".connection-row__host").text()).toBe("acme.example");
	});

	it("gives a row with no icon the letter avatar", () => {
		const w = card(ACME);
		expect(w.find('[data-test="logo-image"]').exists()).toBe(false);
		expect(w.find('[data-test="logo-letter"]').text()).toBe("A");
	});

	it("gives the managed row the letter avatar and no Remove", () => {
		const w = card({ server_name: "Main Frappe Site", status: "Active", managed: true });
		expect(w.find('[data-test="logo-letter"]').exists()).toBe(true);
		expect(w.find('[data-test="remove"]').exists()).toBe(false);
	});

	it("omits the logo inside a connector group", () => {
		const w = mount(ConnectionCard, { props: { connection: ACME, showLogo: false } });
		expect(w.find(".connector-logo").exists()).toBe(false);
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
		for (const k of ["test", "toggle", "remove"]) await w.find(`[data-test="${k}"]`).trigger("click");
		expect(w.emitted("open")).toBeUndefined();
	});

	it("nests no interactive element inside another", () => {
		const w = card(expired);
		expect(w.findAll("button button, a button, button a")).toHaveLength(0);
	});
});

describe("ConnectionCard compact (inside a connector group)", () => {
	const compact = (extra = {}) => mount(ConnectionCard, { props: { connection: { ...ACME, ...extra }, compact: true } });
	const pick = async (w, key) => {
		await w.find('[data-test="row-menu-trigger"]').trigger("click");
		await w.find(`[data-test="${key}"]`).trigger("click");
	};

	it("hides the hostname, shows the status dot and the tool count", () => {
		const w = compact();
		expect(w.find(".connection-row__host").exists()).toBe(false);
		expect(w.find(".connection-row__dot").exists()).toBe(true);
		expect(w.find('[data-test="tool-count"]').text()).toBe("12 tools");
	});

	it("keeps the standalone row's hostname and buttons when not compact", () => {
		const w = card(ACME);
		expect(w.find(".connection-row__host").text()).toBe("acme.example");
		expect(w.find('[data-test="row-menu-trigger"]').exists()).toBe(false);
		for (const k of ["toggle", "remove", "test"]) expect(w.find(`[data-test="${k}"]`).exists()).toBe(true);
	});

	it.each(["toggle", "remove", "test"])("menu %s emits the same event as the button, with the server name", async (key) => {
		const w = compact();
		await pick(w, key);
		expect(w.emitted(key)).toEqual([["Acme"]]);
		expect(w.emitted("open")).toBeUndefined();
	});

	it("the menu offers Edit for a hand-entered row and emits edit", async () => {
		const w = compact({ auth_type: "APIKey" });
		await pick(w, "edit");
		expect(w.emitted("edit")).toEqual([["Acme"]]);
	});

	it("the menu withholds Edit from a wizard-built row", async () => {
		const w = compact();
		await w.find('[data-test="row-menu-trigger"]').trigger("click");
		expect(w.find('[data-test="edit"]').exists()).toBe(false);
	});

	it("labels the toggle Enable on a disabled row", async () => {
		const w = compact({ enabled: false });
		await w.find('[data-test="row-menu-trigger"]').trigger("click");
		expect(w.find('[data-test="toggle"]').text()).toBe("Enable");
	});
});
