import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import ConnectedOverview from "./ConnectedOverview.vue";
import { groupConnections } from "./connectorGroups";

// AR list_connections rows (assistant_runtime api/users/mcp_servers.py): a connector's apps carry
// `connector`, the count fields come from the server's last capability probe.
const row = (server_name, extra = {}) => ({ server_name, status: "Active", enabled: true, tool_count: 0, ...extra });
const GMAIL = row("Gmail", { connector: "google-workspace", tool_count: 14 });
const DRIVE = row("Google Drive", { connector: "google-workspace", tool_count: 11 });
const XERO = row("Xero", { connector: "xero", tool_count: 9, status: "Token Expired" });
const GITHUB = row("GitHub", { tool_count: 9 });

const mountOverview = (rows, props = {}) =>
	mount(ConnectedOverview, {
		props: { entries: groupConnections(rows, []), ready: true, endpointUrl: "", ...props },
	});
const stat = (w, key) => w.find(`[data-test="stat-${key}"]`);
// "4 apps": the stat's number and its label.
const statText = (w, key) => `${stat(w, key).find("dd").text()} ${stat(w, key).find("dt").text()}`;

describe("ConnectedOverview", () => {
	it("the overview counts apps, sign-ins, tools and those needing you", () => {
		const w = mountOverview([GMAIL, DRIVE, XERO, GITHUB]);
		expect(statText(w, "apps")).toBe("4 apps");
		// Google Workspace's two apps share one sign-in.
		expect(statText(w, "sign-ins")).toBe("3 sign-ins");
		expect(statText(w, "tools")).toBe("43 tools");
		expect(statText(w, "needs-you")).toBe("1 needs you");
		expect(w.find('[data-test="carries"]').text()).toContain("43 tools from your apps reach every conversation.");
	});

	it("leaves a switched-off app's tools out of the total", () => {
		const w = mountOverview([GMAIL, { ...DRIVE, enabled: false }]);
		expect(statText(w, "tools")).toBe("14 tools");
		expect(statText(w, "apps")).toBe("2 apps");
	});

	it("an unmeasured row hides the tool total", () => {
		// AR sends null until it has probed a server (a connection added moments ago).
		const w = mountOverview([GMAIL, { ...GITHUB, tool_count: null }]);
		expect(stat(w, "tools").exists()).toBe(false);
		const carries = w.find('[data-test="carries"]').text();
		expect(carries).toContain("Tools from your apps reach every conversation.");
		expect(carries).not.toMatch(/\d/);
	});

	// Every FAC Cloud user has the managed "Main Frappe Site" row, and AR leaves its counts null until
	// it is probed (mcp_servers.py nulls them while last_probed_at is blank), so this is the usual state.
	const MANAGED = row("Main Frappe Site", { managed: true, tool_count: null });

	it("the managed site row, unmeasured, does not hide the total and the total is not worded as whole", () => {
		const w = mountOverview([MANAGED, GMAIL, DRIVE]);
		expect(statText(w, "tools")).toBe("25 tools from apps");
		expect(w.find('[data-test="carries"]').text()).toContain(
			"25 tools from your apps, plus this site's own, reach every conversation.",
		);
	});

	it("the managed site row alone gives a line without a number", () => {
		const w = mountOverview([MANAGED]);
		expect(stat(w, "tools").exists()).toBe(false);
		const carries = w.find('[data-test="carries"]').text();
		expect(carries).toContain("This site's own tools reach every conversation.");
		expect(carries).not.toMatch(/\d/);
	});

	it("an unmeasured app beside the managed row still hides the total", () => {
		const w = mountOverview([MANAGED, GMAIL, { ...GITHUB, tool_count: null }]);
		expect(stat(w, "tools").exists()).toBe(false);
	});

	it("needs you counts one per sign-in, errors included, as the amber edges do", () => {
		const expired = { connector: "google-workspace", status: "Token Expired" };
		const w = mountOverview([
			{ ...GMAIL, ...expired },
			{ ...DRIVE, ...expired },
			{ ...GITHUB, status: "Error" },
			XERO,
			row("Fine", { tool_count: 1 }),
		]);
		expect(statText(w, "needs-you")).toBe("3 needs you");
	});

	it("an unmeasured app that is switched off does not hide the total", () => {
		const w = mountOverview([GMAIL, { ...GITHUB, tool_count: null, enabled: false }]);
		expect(statText(w, "tools")).toBe("14 tools");
	});

	it("uses the singular for one", () => {
		const w = mountOverview([{ ...GITHUB, tool_count: 1 }]);
		expect(statText(w, "apps")).toBe("1 app");
		expect(statText(w, "sign-ins")).toBe("1 sign-in");
		expect(statText(w, "tools")).toBe("1 tool");
		expect(w.find('[data-test="carries"]').text()).toContain("1 tool from your apps reaches every conversation.");
	});

	it("says nothing about counts before the list has loaded", () => {
		const w = mountOverview([], { ready: false });
		expect(w.find('[data-test="at-a-glance"]').exists()).toBe(false);
		expect(w.find('[data-test="carries"]').exists()).toBe(false);
	});

	it("says nothing about counts with nothing connected, and keeps the panel for other apps", () => {
		const w = mountOverview([], { endpointUrl: "https://erp.example/mcp" });
		expect(w.find('[data-test="at-a-glance"]').exists()).toBe(false);
		expect(w.find('[data-test="carries"]').exists()).toBe(false);
		expect(w.findComponent({ name: "ExternalClientsPanel" }).props("endpointUrl")).toBe("https://erp.example/mcp");
	});

	it("links to fine-tuning and keeps the panel for other apps", async () => {
		const w = mountOverview([GMAIL], { endpointUrl: "https://erp.example/mcp" });
		await w.find('[data-test="fine-tune"]').trigger("click");
		expect(w.emitted("fine-tune")).toHaveLength(1);
		expect(w.findComponent({ name: "ExternalClientsPanel" }).props("endpointUrl")).toBe("https://erp.example/mcp");
	});
});
