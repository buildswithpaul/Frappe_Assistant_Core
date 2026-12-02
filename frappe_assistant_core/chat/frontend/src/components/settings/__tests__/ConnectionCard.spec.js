import { describe, it, expect } from "vitest";
import { mount } from "@vue/test-utils";
import ConnectionCard from "@/components/settings/connections/ConnectionCard.vue";

const managed = { server_name: "Main Frappe Site", status: "Active", managed: true };
const personal = {
	server_name: "Acme CRM",
	status: "Active",
	managed: false,
	// auth_type is required on the doctype; a hand-entered connection is the
	// only kind the edit form can serve.
	auth_type: "APIKey",
};

describe("ConnectionCard", () => {
	it("hides remove and edit on a managed connection", () => {
		const w = mount(ConnectionCard, { props: { connection: managed } });
		expect(w.find('[data-test="remove"]').exists()).toBe(false);
		expect(w.find('[data-test="edit"]').exists()).toBe(false);
	});

	it("labels a managed connection as always on", () => {
		const w = mount(ConnectionCard, { props: { connection: managed } });
		expect(w.text()).toContain("Always on");
	});

	it("offers remove and edit on a personal connection", () => {
		const w = mount(ConnectionCard, { props: { connection: personal } });
		expect(w.find('[data-test="remove"]').exists()).toBe(true);
		expect(w.find('[data-test="edit"]').exists()).toBe(true);
	});

	it("emits remove with the server name", async () => {
		const w = mount(ConnectionCard, { props: { connection: personal } });
		await w.find('[data-test="remove"]').trigger("click");
		expect(w.emitted("remove")[0]).toEqual(["Acme CRM"]);
	});

	it("shows the error message when the connection is broken", () => {
		const w = mount(ConnectionCard, {
			props: { connection: { ...personal, status: "Error", error_message: "unreachable" } },
		});
		expect(w.text()).toContain("unreachable");
	});
});

describe("ConnectionCard capability counts and open", () => {
	it("shows what the server offers", () => {
		const w = mount(ConnectionCard, {
			props: { connection: { ...personal, tool_count: 41, skill_count: 1, prompt_count: 0 } },
		});
		const text = w.find('[data-test="counts"]').text();
		expect(text).toContain("41 tools");
		expect(text).toContain("1 skill");
		expect(text).not.toContain("prompt");
	});

	it("says not measured yet, never 0, when nothing was measured", () => {
		const w = mount(ConnectionCard, {
			props: { connection: { ...personal, tool_count: null } },
		});
		const text = w.find('[data-test="counts"]').text();
		expect(text).toBe("not measured yet");
		expect(text).not.toMatch(/\b0\b/);
	});

	it("emits open with the server name when the card body is clicked", async () => {
		const w = mount(ConnectionCard, { props: { connection: personal } });
		await w.find('[data-test="connection-card"]').trigger("click");
		expect(w.emitted("open")[0]).toEqual(["Acme CRM"]);
	});

	it("does not open the detail view when an action button is clicked", async () => {
		const w = mount(ConnectionCard, { props: { connection: personal } });
		await w.find('[data-test="test"]').trigger("click");
		expect(w.emitted("test")).toHaveLength(1);
		expect(w.emitted("open")).toBeUndefined();
	});
});

describe("ConnectionCard compact", () => {
	const compact = (connection) => mount(ConnectionCard, { props: { connection, compact: true } });

	it("keeps the standalone hostname and buttons without compact", () => {
		const w = mount(ConnectionCard, { props: { connection: personal } });
		expect(w.find(".connection-row__host").exists()).toBe(true);
		expect(w.find('[data-test="row-menu-trigger"]').exists()).toBe(false);
	});

	it("shows no hostname, the tool count and a status dot", () => {
		const w = compact({ ...personal, endpoint_url: "https://acme.example/mcp", tool_count: 12 });
		expect(w.find(".connection-row__host").exists()).toBe(false);
		expect(w.find('[data-test="tool-count"]').text()).toBe("12 tools");
		expect(w.find(".connection-row__dot").exists()).toBe(true);
	});

	it("each menu action emits the event and payload of today's button", async () => {
		const w = compact(personal);
		for (const key of ["toggle", "edit", "remove", "test"]) {
			await w.find('[data-test="row-menu-trigger"]').trigger("click");
			await w.find(`[data-test="${key}"]`).trigger("click");
			expect(w.emitted(key)).toEqual([["Acme CRM"]]);
		}
		expect(w.emitted("open")).toBeUndefined();
	});

	it("offers only Test on the managed row", async () => {
		const w = compact(managed);
		await w.find('[data-test="row-menu-trigger"]').trigger("click");
		expect(w.findAll('[role="menuitem"]').map((i) => i.text())).toEqual(["Test"]);
	});

	it("keeps the Reconnect strip visible on a row that needs it", () => {
		const w = compact({ ...personal, status: "Token Expired" });
		expect(w.find('[data-test="reconnect"]').exists()).toBe(true);
	});
});
