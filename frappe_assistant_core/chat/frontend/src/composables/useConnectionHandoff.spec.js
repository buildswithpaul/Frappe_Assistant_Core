import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { defineComponent, reactive } from "vue";

vi.mock("@/api/client", () => {
	const api = { connections: { readResource: vi.fn() } };
	return { api, default: api };
});

import api from "@/api/client";
import { useConnectionHandoff } from "./useConnectionHandoff";

const REVIEW = { name: "GitHub:review-pr", arguments: [] };
const PLAN = { supported: true, text: "# Plan", file_name: "Plan.md", mime_type: "text/markdown" };

const deferred = () => {
	let resolve;
	const promise = new Promise((r) => (resolve = r));
	return { promise, resolve };
};

// Like vue-router, replace() settles later: route.query only changes once it does, so a
// second replace built from the query in between would undo the first.
function makeRoute(query, params = {}) {
	const route = reactive({ path: "/", query, params, hash: "" });
	const router = {
		replace: vi.fn(async ({ query: next }) => {
			await new Promise((r) => setTimeout(r));
			route.query = Object.fromEntries(Object.entries(next).filter(([, v]) => v !== undefined));
		}),
	};
	return { route, router };
}

// A store whose loadTemplates behaves like templateStore's: isLoading flips on synchronously.
function makeTemplateStore({ templates = [], available = [REVIEW] } = {}) {
	const store = reactive({ templates, isLoading: false, loadTemplates: null });
	store.loadTemplates = vi.fn(async () => {
		if (store.isLoading) return;
		store.isLoading = true;
		await Promise.resolve();
		store.templates = available;
		store.isLoading = false;
	});
	return store;
}

function mountHandoff(query, { params = {}, ...overrides } = {}) {
	const { route, router } = makeRoute(query, params);
	const deps = {
		route,
		router,
		templateStore: makeTemplateStore(),
		useTemplate: vi.fn(),
		isNewChat: () => !route.params.sessionId,
		handToComposer: vi.fn(() => vi.fn()),
		notify: vi.fn(),
		...overrides,
	};
	const wrapper = mount(
		defineComponent({
			setup() {
				useConnectionHandoff(deps);
				return () => null;
			},
		})
	);
	return { ...deps, wrapper };
}

const settle = async () => {
	await flushPromises();
	await new Promise((r) => setTimeout(r));
	await flushPromises();
};

beforeEach(() => api.connections.readResource.mockReset());

describe("useConnectionHandoff: ?template=", () => {
	it("uses the named template once templates load, then drops it from the query", async () => {
		const deps = mountHandoff({ template: "GitHub:review-pr" });
		await settle();
		expect(deps.templateStore.loadTemplates).toHaveBeenCalledTimes(1);
		expect(deps.useTemplate).toHaveBeenCalledTimes(1);
		expect(deps.useTemplate).toHaveBeenCalledWith(REVIEW);
		expect(deps.route.query).toEqual({});
		expect(deps.notify).not.toHaveBeenCalled();
	});

	it("waits for a load another component already started", async () => {
		const templateStore = makeTemplateStore();
		// The slash menu or the template browser can be mid-load when the hand-off lands.
		templateStore.isLoading = true;
		const deps = mountHandoff({ template: "GitHub:review-pr" }, { templateStore });
		await settle();
		expect(deps.useTemplate).not.toHaveBeenCalled();
		expect(deps.notify).not.toHaveBeenCalled();

		templateStore.templates = [REVIEW];
		templateStore.isLoading = false;
		await settle();
		expect(deps.useTemplate).toHaveBeenCalledWith(REVIEW);
		expect(deps.notify).not.toHaveBeenCalled();
	});

	it("does not reload templates that are already there", async () => {
		const templateStore = makeTemplateStore({ templates: [REVIEW] });
		const deps = mountHandoff({ template: "GitHub:review-pr" }, { templateStore });
		await settle();
		expect(templateStore.loadTemplates).not.toHaveBeenCalled();
		expect(deps.useTemplate).toHaveBeenCalledWith(REVIEW);
	});

	it("says an unknown template is gone and drops it from the query", async () => {
		const deps = mountHandoff({ template: "GitHub:removed" });
		await settle();
		expect(deps.useTemplate).not.toHaveBeenCalled();
		expect(deps.notify).toHaveBeenCalledWith("That prompt is no longer available");
		expect(deps.route.query).toEqual({});
	});

	it("drops the param but leaves an open conversation's draft alone", async () => {
		const deps = mountHandoff({ template: "GitHub:review-pr" }, { params: { sessionId: "s1" } });
		await settle();
		expect(deps.templateStore.loadTemplates).not.toHaveBeenCalled();
		expect(deps.useTemplate).not.toHaveBeenCalled();
		expect(deps.route.query).toEqual({});
	});

	it("leaves ?prompt= alone for usePromptFromRoute", async () => {
		const deps = mountHandoff({ prompt: "Hello" });
		await settle();
		expect(deps.router.replace).not.toHaveBeenCalled();
		expect(deps.route.query).toEqual({ prompt: "Hello" });
	});
});

describe("useConnectionHandoff: ?attach_server=&attach_uri=", () => {
	it("reads the resource once, hands the file to the composer and drops every attach param", async () => {
		api.connections.readResource.mockResolvedValue(PLAN);
		const deps = mountHandoff({
			attach_server: "Notion",
			attach_uri: "n://p/1",
			attach_name: "Plan",
			keep: "1",
		});
		await settle();
		expect(api.connections.readResource).toHaveBeenCalledTimes(1);
		expect(api.connections.readResource).toHaveBeenCalledWith("Notion", "n://p/1", "Plan");
		expect(deps.handToComposer).toHaveBeenCalledTimes(1);
		expect(deps.handToComposer.mock.calls[0][0][0].name).toBe("Plan.md");
		expect(deps.route.query).toEqual({ keep: "1" });
	});

	it("reads without a name when the link carries none", async () => {
		api.connections.readResource.mockResolvedValue(PLAN);
		const deps = mountHandoff({ attach_server: "Notion", attach_uri: "n://p/1" });
		await settle();
		expect(api.connections.readResource).toHaveBeenCalledWith("Notion", "n://p/1", null);
		expect(deps.route.query).toEqual({});
	});

	it("drops a half link without reading", async () => {
		const deps = mountHandoff({ attach_server: "Notion" });
		await settle();
		expect(api.connections.readResource).not.toHaveBeenCalled();
		expect(deps.route.query).toEqual({});
	});

	it("drops the params but attaches nothing to an open conversation", async () => {
		const deps = mountHandoff(
			{ attach_server: "Notion", attach_uri: "n://p/1" },
			{ params: { sessionId: "s1" } }
		);
		await settle();
		expect(api.connections.readResource).not.toHaveBeenCalled();
		expect(deps.handToComposer).not.toHaveBeenCalled();
		expect(deps.route.query).toEqual({});
	});

	it("strips a template and an attach link together in one replace", async () => {
		api.connections.readResource.mockResolvedValue(PLAN);
		const deps = mountHandoff({
			template: "GitHub:review-pr",
			attach_server: "Notion",
			attach_uri: "n://p/1",
			keep: "1",
		});
		await settle();
		expect(deps.router.replace).toHaveBeenCalledTimes(1);
		expect(deps.route.query).toEqual({ keep: "1" });
		expect(deps.useTemplate).toHaveBeenCalledWith(REVIEW);
		expect(deps.handToComposer).toHaveBeenCalledTimes(1);
	});
});

describe("useConnectionHandoff: a hand-off belongs to the chat that asked", () => {
	it("drops a read that finishes after the view unmounted", async () => {
		const read = deferred();
		api.connections.readResource.mockReturnValue(read.promise);
		const deps = mountHandoff({ attach_server: "Notion", attach_uri: "n://p/1" });
		await settle();
		deps.wrapper.unmount();
		read.resolve(PLAN);
		await settle();
		expect(deps.handToComposer).not.toHaveBeenCalled();
	});

	it("drops a read that finishes after the conversation changed", async () => {
		const read = deferred();
		api.connections.readResource.mockReturnValue(read.promise);
		const deps = mountHandoff({ attach_server: "Notion", attach_uri: "n://p/1" });
		await settle();
		deps.route.params = { sessionId: "s2" };
		await settle();
		read.resolve(PLAN);
		await settle();
		expect(deps.handToComposer).not.toHaveBeenCalled();
	});

	it("withdraws files still waiting for a composer when the view unmounts", async () => {
		api.connections.readResource.mockResolvedValue(PLAN);
		const cancel = vi.fn();
		const deps = mountHandoff(
			{ attach_server: "Notion", attach_uri: "n://p/1" },
			{ handToComposer: vi.fn(() => cancel) }
		);
		await settle();
		expect(cancel).not.toHaveBeenCalled();
		deps.wrapper.unmount();
		expect(cancel).toHaveBeenCalledTimes(1);
	});
});
