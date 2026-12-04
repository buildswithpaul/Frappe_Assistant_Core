import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";

const list = vi.fn();
const listConnectors = vi.fn();

vi.mock("@/api/client", () => {
	const api = {
		connections: { list: (...a) => list(...a), listConnectors: (...a) => listConnectors(...a) },
	};
	return { api, default: api };
});

import { useTemplateStore } from "@/stores/templateStore";
import ConnectNudge from "./ConnectNudge.vue";

const github = { server_name: "GitHub", enabled: true, status: "Active", managed: false };
const prompt = { name: "GitHub:review-pr", original_name: "review-pr", server: "GitHub" };
const connector = { slug: "notion", title: "Notion", plan_allowed: true, apps: [] };

// Production reaches these states through connectionsStore.load() and the template
// store's loadTemplates(); here the templates are seeded and the API is mocked.
async function mountNudge({ connections = [], templates = [], catalog = { supported: true, connectors: [] } } = {}) {
	list.mockResolvedValue({ connections });
	listConnectors.mockResolvedValue(catalog);
	useTemplateStore().templates = templates;
	const w = mount(ConnectNudge);
	await flushPromises();
	return w;
}

describe("ConnectNudge", () => {
	beforeEach(() => {
		setActivePinia(createPinia());
		localStorage.clear();
		list.mockReset();
		listConnectors.mockReset();
	});

	it("names the connected server and emits its template to run", async () => {
		const w = await mountNudge({ connections: [github], templates: [prompt] });
		expect(w.text()).toContain("GitHub is connected — try /review-pr");
		await w.get('[data-test="connect-nudge-action"]').trigger("click");
		expect(w.emitted("use-template")).toEqual([[prompt]]);
		expect(w.emitted("suggestion")).toBeUndefined();
	});

	it("falls back to the part after the colon when original_name is missing", async () => {
		const w = await mountNudge({ connections: [github], templates: [{ name: "GitHub:triage", server: "GitHub" }] });
		expect(w.text()).toContain("try /triage");
	});

	it("offers a read-only question instead of a prompt that opens a form", async () => {
		// GitHub's MCP server lists AssignCodingAgent first, and it requires a repo.
		const assign = { name: "GitHub:AssignCodingAgent", server: "GitHub", arguments: [{ name: "repo", required: true }] };
		const w = await mountNudge({ connections: [{ ...github, connector_app: "github" }], templates: [assign] });
		expect(w.text()).not.toContain("AssignCodingAgent");
		expect(w.text()).toContain("GitHub is connected — try “What pull requests are waiting for my review?”");
		await w.get('[data-test="connect-nudge-action"]').trigger("click");
		expect(w.emitted("suggestion")).toEqual([["What pull requests are waiting for my review?"]]);
		expect(w.emitted("use-template")).toBeUndefined();
	});

	it("keeps a prompt whose fields are all optional", async () => {
		const optional = { ...prompt, arguments: [{ name: "since", required: false }] };
		const w = await mountNudge({ connections: [github], templates: [optional] });
		expect(w.text()).toContain("try /review-pr");
	});

	it("asks a general question for an app it has no starter for", async () => {
		const jira = { server_name: "Jira", enabled: true, status: "Active", managed: false, connector_app: null };
		const w = await mountNudge({ connections: [jira] });
		expect(w.text()).toContain("Jira is connected — try “What can you help me with in Jira?”");
	});

	it("names the most recently connected app", async () => {
		const gmail = { server_name: "Gmail", enabled: true, status: "Active", managed: false, connector_app: "gmail", connected_at: "2026-12-03 15:27:36" };
		const gh = { ...github, connector_app: "github", connected_at: "2026-12-03 16:44:53" };
		const w = await mountNudge({ connections: [gmail, gh] });
		expect(w.text()).toContain("GitHub is connected");
	});

	it("invites to connect when none is connected and the catalog has an available connector", async () => {
		const w = await mountNudge({ catalog: { supported: true, connectors: [connector] } });
		expect(w.text()).toContain("Connect the tools you use");
		await w.get('[data-test="connect-nudge-action"]').trigger("click");
		expect(w.emitted("navigate")).toEqual([["/connections"]]);
	});

	it("renders one nudge when a connection with a prompt and a catalog both exist", async () => {
		const w = await mountNudge({
			connections: [github],
			templates: [prompt],
			catalog: { supported: true, connectors: [connector] },
		});
		expect(w.findAll('[data-test="connect-nudge"]')).toHaveLength(1);
		expect(w.text()).not.toContain("Connect the tools you use");
	});

	it("renders nothing when the catalog is unsupported", async () => {
		const w = await mountNudge({ catalog: { supported: false, connectors: [] } });
		expect(w.find('[data-test="connect-nudge"]').exists()).toBe(false);
	});

	it("renders nothing when the catalog is empty or has no plan-allowed connector", async () => {
		expect((await mountNudge()).find('[data-test="connect-nudge"]').exists()).toBe(false);
		const locked = { ...connector, plan_allowed: false };
		const w = await mountNudge({ catalog: { supported: true, connectors: [locked] } });
		expect(w.find('[data-test="connect-nudge"]').exists()).toBe(false);
	});

	it("stores a dismiss flag and hides the nudge", async () => {
		const w = await mountNudge({ catalog: { supported: true, connectors: [connector] } });
		await w.get('[data-test="connect-nudge-dismiss"]').trigger("click");
		expect(localStorage.getItem("faco.connect_nudge_dismissed")).toBe("1");
		expect(w.find('[data-test="connect-nudge"]').exists()).toBe(false);
	});

	it("stays hidden on the next visit once dismissed", async () => {
		localStorage.setItem("faco.connect_nudge_dismissed", "1");
		const w = await mountNudge({ catalog: { supported: true, connectors: [connector] } });
		expect(w.find('[data-test="connect-nudge"]').exists()).toBe(false);
	});

	it("still dismisses when localStorage throws", async () => {
		const w = await mountNudge({ catalog: { supported: true, connectors: [connector] } });
		const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
			throw new Error("denied");
		});
		await w.get('[data-test="connect-nudge-dismiss"]').trigger("click");
		spy.mockRestore();
		expect(w.find('[data-test="connect-nudge"]').exists()).toBe(false);
	});

	it("does not fetch the catalog once dismissed", async () => {
		localStorage.setItem("faco.connect_nudge_dismissed", "1");
		await mountNudge({ catalog: { supported: true, connectors: [connector] } });
		expect(listConnectors).not.toHaveBeenCalled();
	});

	it("does not fetch the catalog when an external server is connected", async () => {
		await mountNudge({ connections: [github], templates: [prompt] });
		expect(listConnectors).not.toHaveBeenCalled();
	});
});
