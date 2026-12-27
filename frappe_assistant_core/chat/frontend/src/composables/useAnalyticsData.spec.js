import { flushPromises } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/api/client", () => ({
	api: {
		analytics: {
			getData: vi.fn(),
			getMyUsage: vi.fn(),
			getConversations: vi.fn(),
			getMessageCredits: vi.fn(),
		},
	},
}));

import { api } from "@/api/client";
import { useAnalyticsData } from "./useAnalyticsData";

describe("useAnalyticsData scope", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		api.analytics.getData.mockResolvedValue({ summary: {}, is_admin: true });
		api.analytics.getMyUsage.mockResolvedValue({ summary: { request_count: 3 }, daily: [] });
	});

	it("defaults to the workspace scope", async () => {
		await useAnalyticsData().loadData(7);
		expect(api.analytics.getData).toHaveBeenCalledWith(7);
		expect(api.analytics.getMyUsage).not.toHaveBeenCalled();
	});

	it("fetches only the member's own usage in the me scope", async () => {
		const usage = useAnalyticsData({ scope: "me" });
		await usage.loadData(7);
		expect(api.analytics.getMyUsage).toHaveBeenCalledWith(7);
		expect(api.analytics.getData).not.toHaveBeenCalled();
		expect(usage.summary.value.request_count).toBe(3);
	});

	it("skips workspace-only conversation calls in the me scope", async () => {
		const usage = useAnalyticsData({ scope: "me" });
		await usage.loadConversations({ start: "2026-12-14", end: "2026-12-27" });
		usage.loadMoreConversations();
		await usage.loadMessageCredits("c1");
		expect(api.analytics.getConversations).not.toHaveBeenCalled();
		expect(api.analytics.getMessageCredits).not.toHaveBeenCalled();
	});
});

const CYCLE = { start: "2026-12-14", end: "2026-12-27" };
const PREVIOUS = { start: "2026-11-14", end: "2026-12-13" };

const page = (ids, { offset = 0, has_more = false } = {}) => ({
	conversations: ids.map((conversation_id) => ({ conversation_id })),
	pagination: { limit: 50, offset, has_more },
});

function deferred() {
	let resolve;
	let reject;
	const promise = new Promise((res, rej) => {
		resolve = res;
		reject = rej;
	});
	return { promise, resolve, reject };
}

const ids = (usage) => usage.conversations.value.map((c) => c.conversation_id);

describe("useAnalyticsData conversations", () => {
	beforeEach(() => vi.clearAllMocks());

	it("pages through the window it was asked for", async () => {
		api.analytics.getConversations
			.mockResolvedValueOnce(page(["a"], { has_more: true }))
			.mockResolvedValueOnce(page(["b"], { offset: 50 }));
		const usage = useAnalyticsData();
		await usage.loadConversations(CYCLE);
		usage.loadMoreConversations();
		await flushPromises();
		expect(api.analytics.getConversations).toHaveBeenLastCalledWith(CYCLE.start, CYCLE.end, {
			limit: 50,
			offset: 50,
		});
		expect(ids(usage)).toEqual(["a", "b"]);
	});

	it("asks for a page once while it is on its way", async () => {
		api.analytics.getConversations
			.mockResolvedValueOnce(page(["a"], { has_more: true }))
			.mockReturnValue(new Promise(() => {}));
		const usage = useAnalyticsData();
		await usage.loadConversations(CYCLE);
		usage.loadMoreConversations();
		usage.loadMoreConversations();
		expect(api.analytics.getConversations).toHaveBeenCalledTimes(2);
	});

	it("empties the list while another window loads", async () => {
		api.analytics.getConversations
			.mockResolvedValueOnce(page(["a"], { has_more: true }))
			.mockReturnValue(new Promise(() => {}));
		const usage = useAnalyticsData();
		await usage.loadConversations(CYCLE);
		usage.loadConversations(PREVIOUS);
		expect(ids(usage)).toEqual([]);
		expect(usage.conversationsPagination.value.has_more).toBe(false);
		expect(usage.conversationsLoading.value).toBe(true);
	});

	it("drops a reply for an earlier window", async () => {
		const earlier = deferred();
		const current = deferred();
		api.analytics.getConversations.mockReturnValueOnce(earlier.promise).mockReturnValueOnce(current.promise);
		const usage = useAnalyticsData();
		usage.loadConversations(CYCLE);
		usage.loadConversations(PREVIOUS);
		earlier.resolve(page(["stale"]));
		await flushPromises();
		expect(ids(usage)).toEqual([]);
		expect(usage.conversationsLoading.value).toBe(true);
		current.resolve(page(["fresh"]));
		await flushPromises();
		expect(ids(usage)).toEqual(["fresh"]);
		expect(usage.conversationsLoading.value).toBe(false);
	});

	it("drops a further page that arrives after the window changed", async () => {
		const more = deferred();
		api.analytics.getConversations
			.mockResolvedValueOnce(page(["a"], { has_more: true }))
			.mockReturnValueOnce(more.promise)
			.mockResolvedValueOnce(page(["fresh"]));
		const usage = useAnalyticsData();
		await usage.loadConversations(CYCLE);
		usage.loadMoreConversations();
		await usage.loadConversations(PREVIOUS);
		more.resolve(page(["stale"], { offset: 50 }));
		await flushPromises();
		expect(ids(usage)).toEqual(["fresh"]);
	});

	it("ignores the failure of an earlier window", async () => {
		const earlier = deferred();
		api.analytics.getConversations.mockReturnValueOnce(earlier.promise).mockResolvedValueOnce(page(["fresh"]));
		const usage = useAnalyticsData();
		usage.loadConversations(CYCLE);
		await usage.loadConversations(PREVIOUS);
		earlier.reject(new Error("late"));
		await flushPromises();
		expect(usage.conversationsError.value).toBeNull();
	});

	// `error` is the page's: it takes the plan section and the table with it.
	it("keeps a failed list out of the page's error", async () => {
		api.analytics.getConversations.mockRejectedValue(new Error("down"));
		const usage = useAnalyticsData();
		await usage.loadConversations(CYCLE);
		expect(usage.conversationsError.value).toBe("down");
		expect(usage.error.value).toBeNull();
	});

	it("forgets a failure as soon as the list is asked for again", async () => {
		api.analytics.getConversations.mockRejectedValueOnce(new Error("down")).mockReturnValue(new Promise(() => {}));
		const usage = useAnalyticsData();
		await usage.loadConversations(CYCLE);
		usage.loadConversations(PREVIOUS);
		expect(usage.conversationsError.value).toBeNull();
	});
});
