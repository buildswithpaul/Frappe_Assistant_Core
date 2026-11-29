import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { shallowMount, flushPromises } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { reactive } from "vue";

const route = reactive({ path: "/", params: {}, query: {}, hash: "", name: "chat" });
const router = {
	push: vi.fn(),
	replace: vi.fn(({ query }) => {
		route.query = Object.fromEntries(Object.entries(query).filter(([, v]) => v !== undefined));
	}),
};

vi.mock("vue-router", () => ({ useRoute: () => route, useRouter: () => router }));
vi.mock("@/composables/useStreaming", () => ({ useStreaming: vi.fn(), reconnectSocket: vi.fn() }));
vi.mock("@/composables/useChatViewInit", () => ({ useChatViewInit: vi.fn() }));
vi.mock("@/api/client", () => {
	const api = {
		chat: { send: vi.fn() },
		users: { getMyCreditStatus: vi.fn().mockResolvedValue(null) },
		templates: { getAll: vi.fn(), getRendered: vi.fn() },
		connections: { readResource: vi.fn() },
	};
	return { api, default: api };
});
vi.mock("@/components/templates/TemplateBrowserModal.vue", () => ({ default: {} }));
vi.mock("@/components/templates/ParameterModal.vue", () => ({ default: {} }));

import { api } from "@/api/client";
import { onComposerFiles } from "@/composables/useComposerFileDrop";
import { useToast } from "@/composables/useToast";
import ChatView from "../ChatView.vue";

// Connections > Prompts and Connections > Resources hand off to a new chat through these links.
describe("ChatView connection hand-offs", () => {
	let release;
	beforeEach(() => {
		setActivePinia(createPinia());
		vi.clearAllMocks();
		useToast().toasts.value = [];
	});
	afterEach(() => release?.());

	it("?template= renders that template into the composer and leaves the query", async () => {
		route.query = { template: "GitHub:review-pr" };
		api.templates.getAll.mockResolvedValue({ templates: [{ name: "GitHub:review-pr", arguments: [] }] });
		api.templates.getRendered.mockResolvedValue({ prompt: "Review this PR" });

		shallowMount(ChatView);
		await flushPromises();

		expect(api.templates.getRendered).toHaveBeenCalledTimes(1);
		expect(api.templates.getRendered).toHaveBeenCalledWith("GitHub:review-pr", {});
		expect(route.query.template).toBeUndefined();
	});

	it("?template= with an unknown name says the prompt is gone", async () => {
		route.query = { template: "GitHub:removed" };
		api.templates.getAll.mockResolvedValue({ templates: [] });

		shallowMount(ChatView);
		await flushPromises();

		expect(api.templates.getRendered).not.toHaveBeenCalled();
		expect(useToast().toasts.value.map((t) => t.message)).toContain("That prompt is no longer available");
		expect(route.query.template).toBeUndefined();
	});

	it("?attach_server=&attach_uri= reads the resource once into the composer", async () => {
		route.query = { attach_server: "Notion", attach_uri: "n://p/1", attach_name: "Plan" };
		api.connections.readResource.mockResolvedValue({
			supported: true,
			text: "# Plan",
			file_name: "Plan.md",
			mime_type: "text/markdown",
		});
		// The composer itself is stubbed by shallowMount; this stands in for its addFiles.
		const addFiles = vi.fn();
		release = onComposerFiles(addFiles);

		shallowMount(ChatView);
		await flushPromises();

		expect(api.connections.readResource).toHaveBeenCalledTimes(1);
		expect(api.connections.readResource).toHaveBeenCalledWith("Notion", "n://p/1", "Plan");
		expect(addFiles).toHaveBeenCalledTimes(1);
		expect(addFiles.mock.calls[0][0][0].name).toBe("Plan.md");
		expect(route.query).toEqual({});
	});
});
