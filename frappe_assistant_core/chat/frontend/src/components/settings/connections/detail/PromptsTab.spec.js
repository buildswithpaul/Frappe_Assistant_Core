import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";

const push = vi.fn();
vi.mock("vue-router", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/api/client", () => {
	const api = { templates: { getAll: vi.fn().mockResolvedValue({ templates: [] }) } };
	return { api, default: api };
});

import api from "@/api/client";
import { useTemplateStore } from "@/stores/templateStore";
import PromptsTab from "./PromptsTab.vue";

const TEMPLATES = [
	{
		name: "GitHub:review-pr",
		title: "review-pr",
		description: "Review a pull request",
		server: "GitHub",
		arguments: [{ name: "repo" }, { name: "number" }],
	},
	{ name: "Notion:summarise", title: "summarise", server: "Notion", arguments: [] },
	{ name: "crm-analysis", title: "CRM analysis", arguments: [] },
];

const mountTab = (templates, connection = { server_name: "GitHub" }) => {
	// The store is filled by templateStore.loadTemplates in production; seeded here to skip the fetch.
	useTemplateStore().templates = templates;
	return mount(PromptsTab, { props: { connection } });
};

describe("PromptsTab", () => {
	beforeEach(() => {
		setActivePinia(createPinia());
		vi.resetAllMocks();
	});

	it("lists only this server's prompts with their argument names", () => {
		const w = mountTab(TEMPLATES);
		const rows = w.findAll('[data-test="prompt-row"]');
		expect(rows).toHaveLength(1);
		expect(rows[0].text()).toContain("review-pr");
		expect(rows[0].text()).toContain("Review a pull request");
		expect(w.find('[data-test="prompt-args"]').text()).toBe("repo, number");
		expect(w.text()).not.toContain("summarise");
		expect(w.text()).not.toContain("CRM analysis");
	});

	it("shows the server's own name when the prompt has no title", () => {
		const w = mountTab([{ name: "GitHub:review-pr", original_name: "review-pr", server: "GitHub" }]);
		const row = w.find('[data-test="prompt-row"]');
		expect(row.text()).toContain("review-pr");
		expect(row.text()).not.toContain("GitHub:review-pr");
	});

	it("Try opens the chat with the prompt in the query", async () => {
		const w = mountTab(TEMPLATES);
		await w.find('[data-test="try"]').trigger("click");
		expect(push).toHaveBeenCalledWith({ path: "/", query: { template: "GitHub:review-pr" } });
	});

	it("shows a loading line, never the empty message, while the first fetch is pending", async () => {
		// A cold open: the store is unseeded and loadTemplates is what fills it.
		let release;
		api.templates.getAll.mockReturnValue(new Promise((r) => (release = r)));
		const w = mountTab([]);
		await flushPromises();
		expect(w.find('[data-test="loading"]').exists()).toBe(true);
		expect(w.find('[data-test="empty"]').exists()).toBe(false);
		release({ templates: TEMPLATES });
		await flushPromises();
		expect(w.findAll('[data-test="prompt-row"]')).toHaveLength(1);
	});

	it("shows a failure with Retry, never the empty message, when the fetch fails", async () => {
		api.templates.getAll.mockRejectedValueOnce(new Error("offline"));
		const w = mountTab([]);
		await flushPromises();
		expect(w.find('[data-test="error"]').text()).toContain("offline");
		expect(w.find('[data-test="empty"]').exists()).toBe(false);
		api.templates.getAll.mockResolvedValueOnce({ templates: TEMPLATES });
		await w.find('[data-test="retry"]').trigger("click");
		await flushPromises();
		expect(w.findAll('[data-test="prompt-row"]')).toHaveLength(1);
	});

	it("offers Reconnect instead of cached prompts on an expired connection", async () => {
		const w = mountTab(TEMPLATES, { server_name: "GitHub", status: "Token Expired" });
		expect(w.find('[data-test="prompt-row"]').exists()).toBe(false);
		await w.find('[data-test="reauth-reconnect"]').trigger("click");
		expect(w.emitted("reconnect")[0]).toEqual(["GitHub"]);
	});

	describe("the managed connection", () => {
		// AR's merge_core_prompts swaps the site's FAC core prompts for its platform copies,
		// so they arrive as server "platform" with is_core, while the count includes them.
		const SITE = "Main Frappe Site";
		const MANAGED_TEMPLATES = [
			{ name: `${SITE}:territory_review`, title: "Territory Review", server: SITE },
			{ name: "platform:sales_analysis", title: "Sales Analysis", server: "platform", is_core: true },
			{ name: "platform:plan_prompt", title: "Plan Prompt", server: "platform" },
			{ name: "Notion:summarise", title: "summarise", server: "Notion" },
		];
		const titles = (w) => w.findAll('[data-test="prompt-row"]').map((r) => r.find(".prompts-tab__name").text());

		it("lists the site's FAC core prompts AR serves in their place", () => {
			const w = mountTab(MANAGED_TEMPLATES, { server_name: SITE, managed: 1 });
			expect(titles(w)).toEqual(["Territory Review", "Sales Analysis"]);
		});

		it("Try opens a core prompt by the name the chat knows it by", async () => {
			const w = mountTab(MANAGED_TEMPLATES, { server_name: SITE, managed: 1 });
			await w.findAll('[data-test="try"]')[1].trigger("click");
			expect(push).toHaveBeenCalledWith({ path: "/", query: { template: "platform:sales_analysis" } });
		});

		it("keeps core prompts off any other connection", () => {
			const w = mountTab(MANAGED_TEMPLATES, { server_name: SITE });
			expect(titles(w)).toEqual(["Territory Review"]);
		});
	});

	it("says so when the server offers no prompts", () => {
		const w = mountTab(TEMPLATES.slice(1));
		expect(w.find('[data-test="empty"]').text()).toBe("GitHub offers no prompts.");
	});
});
