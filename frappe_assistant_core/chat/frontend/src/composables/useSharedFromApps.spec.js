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
	let api;
	const Host = defineComponent({
		setup() {
			api = useSharedFromApps({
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
	return { wrapper, router, pendingPrompt, handToComposer, cancel, api };
}

describe("useSharedFromApps", () => {
	it("holds the share for the user instead of filling the composer on its own", async () => {
		// Any website can POST to the share target, so a share is only ever offered.
		const { pendingPrompt, handToComposer, api } = await mountAt("/chat?shared=1");
		expect(api.incomingShare.value).toEqual({ text: "Please check", files: [pdf] });
		expect(pendingPrompt.value).toBe("");
		expect(handToComposer).not.toHaveBeenCalled();
	});

	it("drafts the text and attaches the files once the user adds the share", async () => {
		const { pendingPrompt, handToComposer, api } = await mountAt("/chat?shared=1");
		api.addShare();
		expect(pendingPrompt.value).toBe("Please check");
		expect(handToComposer).toHaveBeenCalledWith([pdf]);
		expect(api.incomingShare.value).toBeNull();
	});

	it("drops the share, uploading nothing, when the user discards it", async () => {
		const { pendingPrompt, handToComposer, api } = await mountAt("/chat?shared=1");
		api.discardShare();
		expect(api.incomingShare.value).toBeNull();
		expect(pendingPrompt.value).toBe("");
		expect(handToComposer).not.toHaveBeenCalled();
	});

	it("strips the query so a reload does not offer the share again", async () => {
		const { router } = await mountAt("/chat?shared=1");
		expect(router.currentRoute.value.query.shared).toBeUndefined();
	});

	it("leaves an open conversation alone", async () => {
		const { api } = await mountAt("/chat?shared=1", { newChat: false });
		expect(takeShare).not.toHaveBeenCalled();
		expect(api.incomingShare.value).toBeNull();
	});

	it("offers nothing for an empty share", async () => {
		const { api } = await mountAt("/chat?shared=1", { share: { text: "", files: [] } });
		expect(api.incomingShare.value).toBeNull();
	});

	it("does nothing on an ordinary visit", async () => {
		await mountAt("/chat");
		expect(takeShare).not.toHaveBeenCalled();
	});

	it("withdraws added files still waiting when the chat goes away", async () => {
		const { wrapper, cancel, api } = await mountAt("/chat?shared=1");
		api.addShare();
		wrapper.unmount();
		expect(cancel).toHaveBeenCalled();
	});
});
