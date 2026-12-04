import { describe, it, expect, vi } from "vitest";
import { defineComponent, h, ref, nextTick } from "vue";
import { mount, flushPromises } from "@vue/test-utils";
import { createMemoryHistory, createRouter } from "vue-router";
import { useSharedFromApps } from "./useSharedFromApps";

vi.mock("@/utils/sharedFromApps", () => ({ takeShare: vi.fn() }));
import { takeShare } from "@/utils/sharedFromApps";

const pdf = { name: "invoice.pdf" };

async function mountAt(url, { newChat = true, share = { text: "Please check", files: [pdf] } } = {}) {
	takeShare.mockReset().mockResolvedValue(share);
	const router = createRouter({
		history: createMemoryHistory(),
		routes: [{ path: "/chat", component: { render: () => null } }],
	});
	await router.push(url);
	const pendingPrompt = ref("");
	const cancel = vi.fn();
	const handToComposer = vi.fn(() => cancel);
	const Host = defineComponent({
		setup() {
			useSharedFromApps({
				route: router.currentRoute.value,
				router,
				pendingPrompt,
				isNewChat: () => newChat,
				handToComposer,
				caches: {},
			});
			return () => h("div");
		},
	});
	const wrapper = mount(Host, { global: { plugins: [router] } });
	await flushPromises();
	await nextTick();
	return { wrapper, router, pendingPrompt, handToComposer, cancel };
}

describe("useSharedFromApps", () => {
	it("drafts the shared text and attaches the shared files in a new chat", async () => {
		const { pendingPrompt, handToComposer } = await mountAt("/chat?shared=1");
		expect(pendingPrompt.value).toBe("Please check");
		expect(handToComposer).toHaveBeenCalledWith([pdf]);
	});

	it("strips the query so a reload does not paste the share again", async () => {
		const { router } = await mountAt("/chat?shared=1");
		expect(router.currentRoute.value.query.shared).toBeUndefined();
	});

	it("leaves an open conversation alone", async () => {
		const { pendingPrompt, handToComposer } = await mountAt("/chat?shared=1", { newChat: false });
		expect(takeShare).not.toHaveBeenCalled();
		expect(pendingPrompt.value).toBe("");
		expect(handToComposer).not.toHaveBeenCalled();
	});

	it("does nothing on an ordinary visit", async () => {
		await mountAt("/chat");
		expect(takeShare).not.toHaveBeenCalled();
	});

	it("withdraws files still waiting when the chat goes away", async () => {
		const { wrapper, cancel } = await mountAt("/chat?shared=1");
		wrapper.unmount();
		expect(cancel).toHaveBeenCalled();
	});
});
