import { describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { defineComponent, reactive } from "vue";
import { useConnectionHandoff } from "./useConnectionHandoff";

const REVIEW = { name: "GitHub:review-pr", arguments: [] };

// The router replaces the query the way vue-router does: the route object follows.
function makeRoute(query) {
	const route = reactive({ path: "/", query, hash: "" });
	const router = {
		replace: vi.fn(({ query: next }) => {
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

function mountHandoff(query, overrides = {}) {
	const { route, router } = makeRoute(query);
	const deps = {
		route,
		router,
		templateStore: makeTemplateStore(),
		useTemplate: vi.fn(),
		attach: vi.fn(async () => true),
		notify: vi.fn(),
		...overrides,
	};
	mount(
		defineComponent({
			setup() {
				useConnectionHandoff(deps);
				return () => null;
			},
		})
	);
	return deps;
}

describe("useConnectionHandoff: ?template=", () => {
	it("uses the named template once templates load, then drops it from the query", async () => {
		const deps = mountHandoff({ template: "GitHub:review-pr" });
		await flushPromises();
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
		await flushPromises();
		expect(deps.useTemplate).not.toHaveBeenCalled();
		expect(deps.notify).not.toHaveBeenCalled();

		templateStore.templates = [REVIEW];
		templateStore.isLoading = false;
		await flushPromises();
		expect(deps.useTemplate).toHaveBeenCalledWith(REVIEW);
		expect(deps.notify).not.toHaveBeenCalled();
	});

	it("does not reload templates that are already there", async () => {
		const templateStore = makeTemplateStore({ templates: [REVIEW] });
		const deps = mountHandoff({ template: "GitHub:review-pr" }, { templateStore });
		await flushPromises();
		expect(templateStore.loadTemplates).not.toHaveBeenCalled();
		expect(deps.useTemplate).toHaveBeenCalledWith(REVIEW);
	});

	it("says an unknown template is gone and drops it from the query", async () => {
		const deps = mountHandoff({ template: "GitHub:removed" });
		await flushPromises();
		expect(deps.useTemplate).not.toHaveBeenCalled();
		expect(deps.notify).toHaveBeenCalledWith("That prompt is no longer available");
		expect(deps.route.query).toEqual({});
	});

	it("leaves ?prompt= alone for usePromptFromRoute", async () => {
		const deps = mountHandoff({ prompt: "Hello" });
		await flushPromises();
		expect(deps.router.replace).not.toHaveBeenCalled();
		expect(deps.route.query).toEqual({ prompt: "Hello" });
	});
});

describe("useConnectionHandoff: ?attach_server=&attach_uri=", () => {
	it("attaches the resource once and drops every attach param", async () => {
		const deps = mountHandoff({
			attach_server: "Notion",
			attach_uri: "n://p/1",
			attach_name: "Plan",
			keep: "1",
		});
		await flushPromises();
		expect(deps.attach).toHaveBeenCalledTimes(1);
		expect(deps.attach).toHaveBeenCalledWith("Notion", "n://p/1", "Plan");
		expect(deps.route.query).toEqual({ keep: "1" });
	});

	it("attaches without a name when the link carries none", async () => {
		const deps = mountHandoff({ attach_server: "Notion", attach_uri: "n://p/1" });
		await flushPromises();
		expect(deps.attach).toHaveBeenCalledWith("Notion", "n://p/1", null);
		expect(deps.route.query).toEqual({});
	});

	it("drops a half link without attaching", async () => {
		const deps = mountHandoff({ attach_server: "Notion" });
		await flushPromises();
		expect(deps.attach).not.toHaveBeenCalled();
		expect(deps.route.query).toEqual({});
	});
});
