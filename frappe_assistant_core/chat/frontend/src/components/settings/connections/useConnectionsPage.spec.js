import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { defineComponent } from "vue";

vi.mock("@/api/client", () => {
	const api = {
		connections: {
			list: vi.fn(),
			remove: vi.fn().mockResolvedValue({ success: true }),
			setEnabled: vi.fn().mockResolvedValue({ success: true }),
		},
		templates: { getAll: vi.fn() },
	};
	return { api, default: api };
});
vi.mock("vue-router", async (importOriginal) => ({
	...(await importOriginal()),
	useRoute: () => ({ query: {} }),
	useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));

import api from "@/api/client";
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
