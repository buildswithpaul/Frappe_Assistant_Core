import { beforeEach, describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";

const push = vi.fn();
vi.mock("vue-router", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/api/client", () => {
	const api = { templates: { getAll: vi.fn().mockResolvedValue({ templates: [] }) } };
	return { api, default: api };
});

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

const mountTab = (templates) => {
	// The store is filled by templateStore.loadTemplates in production; seeded here to skip the fetch.
	useTemplateStore().templates = templates;
	return mount(PromptsTab, { props: { connection: { server_name: "GitHub" } } });
};

describe("PromptsTab", () => {
	beforeEach(() => {
		setActivePinia(createPinia());
		vi.clearAllMocks();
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

	it("Try opens the chat with the prompt in the query", async () => {
		const w = mountTab(TEMPLATES);
		await w.find('[data-test="try"]').trigger("click");
		expect(push).toHaveBeenCalledWith({ path: "/", query: { prompt: "GitHub:review-pr" } });
	});

	it("says so when the server offers no prompts", () => {
		const w = mountTab(TEMPLATES.slice(1));
		expect(w.find('[data-test="empty"]').text()).toBe("GitHub offers no prompts.");
	});
});
