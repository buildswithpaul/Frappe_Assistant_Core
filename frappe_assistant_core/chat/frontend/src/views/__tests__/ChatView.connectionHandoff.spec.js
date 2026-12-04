import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { shallowMount, flushPromises } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { reactive } from "vue";

const route = reactive({ path: "/", params: {}, query: {}, hash: "", name: "chat" });
// Like vue-router, replace() settles later, and only then does route.query change.
const router = {
	push: vi.fn(),
	replace: vi.fn(async ({ query }) => {
		await new Promise((r) => setTimeout(r));
		route.query = Object.fromEntries(Object.entries(query).filter(([, v]) => v !== undefined));
	}),
};
const settle = async () => {
	await flushPromises();
	await new Promise((r) => setTimeout(r));
	await flushPromises();
};
const PLAN = { supported: true, text: "# Plan", file_name: "Plan.md", mime_type: "text/markdown" };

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
		route.params = {};
	});
	// Every test shares one route, so an earlier test's view must not see a later test's query.
	let mounted = [];
	const mountView = () => {
		const wrapper = shallowMount(ChatView);
		mounted.push(wrapper);
		return wrapper;
	};
	afterEach(() => {
		release?.();
		release = null;
		mounted.forEach((wrapper) => wrapper.unmount());
		mounted = [];
	});

	it("?template= renders that template into the composer and leaves the query", async () => {
		route.query = { template: "GitHub:review-pr" };
		api.templates.getAll.mockResolvedValue({ templates: [{ name: "GitHub:review-pr", arguments: [] }] });
		api.templates.getRendered.mockResolvedValue({ prompt: "Review this PR" });

		mountView();
		await settle();

		expect(api.templates.getRendered).toHaveBeenCalledTimes(1);
		expect(api.templates.getRendered).toHaveBeenCalledWith("GitHub:review-pr", {});
		expect(route.query.template).toBeUndefined();
	});

	it("?template= with an unknown name says the prompt is gone", async () => {
		route.query = { template: "GitHub:removed" };
		api.templates.getAll.mockResolvedValue({ templates: [] });

		mountView();
		await settle();

		expect(api.templates.getRendered).not.toHaveBeenCalled();
		expect(useToast().toasts.value.map((t) => t.message)).toContain("That prompt is no longer available");
		expect(route.query.template).toBeUndefined();
	});

	it("?attach_server=&attach_uri= reads the resource once into the composer", async () => {
		route.query = { attach_server: "Notion", attach_uri: "n://p/1", attach_name: "Plan" };
		api.connections.readResource.mockResolvedValue(PLAN);
		// The composer itself is stubbed by shallowMount; this stands in for its addFiles.
		const addFiles = vi.fn();
		release = onComposerFiles(addFiles);

		mountView();
		await settle();

		expect(api.connections.readResource).toHaveBeenCalledTimes(1);
		expect(api.connections.readResource).toHaveBeenCalledWith("Notion", "n://p/1", "Plan");
		expect(addFiles).toHaveBeenCalledTimes(1);
		expect(addFiles.mock.calls[0][0][0].name).toBe("Plan.md");
		expect(route.query).toEqual({});
	});

	it("an open conversation's link is stripped but neither fills nor attaches", async () => {
		route.params = { sessionId: "s1" };
		route.query = { template: "GitHub:review-pr", attach_server: "Notion", attach_uri: "n://p/1" };
		const addFiles = vi.fn();
		release = onComposerFiles(addFiles);

		mountView();
		await settle();

		expect(api.templates.getAll).not.toHaveBeenCalled();
		expect(api.templates.getRendered).not.toHaveBeenCalled();
		expect(api.connections.readResource).not.toHaveBeenCalled();
		expect(addFiles).not.toHaveBeenCalled();
		expect(route.query).toEqual({});
	});

	it("a resource waiting for a composer is withdrawn when the chat unmounts", async () => {
		route.query = { attach_server: "Notion", attach_uri: "n://p/1" };
		api.connections.readResource.mockResolvedValue(PLAN);

		// Onboarding keeps the composer off screen, so the read file waits for one.
		const wrapper = mountView();
		await settle();
		wrapper.unmount();
		mounted = [];

		const addFiles = vi.fn();
		release = onComposerFiles(addFiles);
		expect(addFiles).not.toHaveBeenCalled();
	});
});
