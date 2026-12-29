import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryHistory, createRouter } from "vue-router";

const QUOTA = {
	quota_used: 2500,
	quota_total: 10000,
	percentage_used: 25,
	billing_cycle_start: "2026-10-05",
	credit_balance: 4000,
};

vi.mock("@/api/client", () => ({
	api: {
		analytics: {
			getData: vi.fn(),
			getConversations: vi.fn(),
			getMessageCredits: vi.fn(),
			getFlowRuns: vi.fn(),
		},
		billing: {
			getQuotaStatus: vi.fn(),
			getAvailableGateways: vi.fn(),
		},
		users: { list: vi.fn() },
		flow: { getStatus: vi.fn() },
	},
}));

import { api } from "@/api/client";
import ConversationDrillDown from "@/components/analytics/ConversationDrillDown.vue";
import CreditPurchaseModal from "@/components/settings/CreditPurchaseModal.vue";
import { resetFlowStatus } from "@/composables/useFlowStatus";
import { useToast } from "@/composables/useToast";
import { useUserStore } from "@/stores/userStore";
import CreditsBand from "./CreditsBand.vue";
import SpendTable from "./SpendTable.vue";
import UsageHero from "./UsageHero.vue";
import { person, win } from "./usageFixtures";
import WorkspaceUsage from "./WorkspaceUsage.vue";

const ASHA = "asha@example.com";
const BINA = "bina@example.com";
const bina = () => person({ user_id: BINA, full_name: "Bina Shah", credits: 100, groups: { chat: 100 } });
const flowSpender = () =>
	person({ kind: "flow", user_id: null, full_name: null, credits: 2000, groups: { flow: 2000 } });

const CYCLE = win({ spenders: [person(), bina()] });
// AR sends the previous month no counter and no quota.
const PREVIOUS = { start: "2026-11-14", end: "2026-12-13", spenders: [person()] };

const reply = (cycle = CYCLE, previous = PREVIOUS) => ({ breakdown: { cycle, previous } });
const page = (...titles) => ({
	conversations: titles.map((title) => ({ conversation_id: title, title, total_credits: 5 })),
	pagination: { limit: 50, offset: 0, has_more: false },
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

// The router of the page being mounted, for mocks that need to look at it mid-mount.
let currentRouter = null;

async function mountUsage(path = "/analytics") {
	const blank = { template: "<div />" };
	const router = createRouter({
		history: createMemoryHistory(),
		routes: [
			{ path: "/analytics", component: blank },
			{ path: "/settings/users", component: blank },
			{ path: "/connections/flow", name: "connections-flow", component: blank },
		],
	});
	currentRouter = router;
	router.push(path);
	await router.isReady();
	const wrapper = mount(WorkspaceUsage, {
		props: { period: "cycle" },
		global: { plugins: [router], stubs: { ConversationDrillDown: true } },
	});
	await flushPromises();
	return { wrapper, router };
}

const table = (wrapper) => wrapper.findComponent(SpendTable);
const hero = (wrapper) => wrapper.findComponent(UsageHero);
const selectRow = async (wrapper, index) => {
	await wrapper.findAll('[data-test="row"]')[index].trigger("click");
	await flushPromises();
};
const showPrevious = async (wrapper) => {
	await wrapper.setProps({ period: "previous" });
	await flushPromises();
};
/** The calls that asked for one person's conversations. */
const personCalls = () => api.analytics.getConversations.mock.calls.filter(([, , options]) => options.user);
const titles = (list) => list.map((conversation) => conversation.title);
const openConversationView = (wrapper) =>
	wrapper
		.findAll(".spend button")
		.find((button) => button.text() === "Conversation")
		.trigger("click");
const retryList = async (wrapper) => {
	await wrapper.get('[data-test="retry-conversations"]').trigger("click");
	await flushPromises();
};
/** Everyone's list answers from `list`; a person's own always succeeds. */
const mockList = (list) =>
	api.analytics.getConversations.mockImplementation(async (start, end, options) =>
		options.user ? page("theirs") : list(options),
	);

describe("WorkspaceUsage", () => {
	beforeEach(() => {
		setActivePinia(createPinia());
		vi.clearAllMocks();
		resetFlowStatus();
		// Only admins reach this page; loadUser sets isAdmin from the server.
		useUserStore().isAdmin = true;
		api.analytics.getData.mockResolvedValue(reply());
		api.analytics.getConversations.mockImplementation(async (start, end, { user }) =>
			page(user ? `${user} from ${start}` : `all from ${start}`),
		);
		api.analytics.getFlowRuns.mockResolvedValue([{ agent: "frappe/Assistant", runs: 4 }]);
		api.flow.getStatus.mockResolvedValue({ flow: false });
		api.billing.getQuotaStatus.mockResolvedValue(QUOTA);
		api.billing.getAvailableGateways.mockResolvedValue({ gateways: [{ name: "stripe", is_recommended: true }] });
		api.users.list.mockResolvedValue({
			users: [{ user_id: ASHA, monthly_credit_limit: 5, credits_used_this_month: 5 }],
			pagination: { has_more: false },
		});
	});

	describe("plan section and credits", () => {
		it("refreshes the quota on mount even when boot loaded one", async () => {
			// Boot's get_boot_payload seeds quotaInfo before any page mounts.
			const store = useUserStore();
			store.quotaInfo = { ...QUOTA, credit_balance: 1 };
			await mountUsage();
			expect(api.billing.getQuotaStatus).toHaveBeenCalledTimes(1);
		});

		it("opens the purchase modal in place", async () => {
			const { wrapper, router } = await mountUsage();
			await wrapper.get('[data-test="buy-credits"]').trigger("click");
			await flushPromises();
			expect(wrapper.findComponent(CreditPurchaseModal).props("isOpen")).toBe(true);
			expect(router.currentRoute.value.path).toBe("/analytics");
		});

		it("strips buy before the purchase modal opens", async () => {
			let buyWhenOpening = "unset";
			api.billing.getAvailableGateways.mockImplementation(async () => {
				buyWhenOpening = currentRouter.currentRoute.value.query.buy;
				return { gateways: [{ name: "stripe", is_recommended: true }] };
			});
			const { wrapper, router } = await mountUsage("/analytics?buy=1");
			expect(buyWhenOpening).toBeUndefined();
			expect(router.currentRoute.value.query.buy).toBeUndefined();
			expect(wrapper.findComponent(CreditPurchaseModal).props("isOpen")).toBe(true);
		});

		it("shows the plan section in place of the band once there is a window", async () => {
			const { wrapper } = await mountUsage();
			expect(hero(wrapper).props("creditBalance")).toBe(4000);
			expect(wrapper.findComponent(CreditsBand).exists()).toBe(false);
			expect(wrapper.findAll('[data-test="buy-credits"]')).toHaveLength(1);
		});

		it("calls the balance unknown when the quota is a fallback", async () => {
			// get_quota_status turns a balance it cannot read into 0.0.
			api.billing.getQuotaStatus.mockResolvedValue({ ...QUOTA, is_fallback: true, credit_balance: 0 });
			const { wrapper } = await mountUsage();
			expect(hero(wrapper).props("creditBalance")).toBeNull();
		});

		it("shows an unknown extra-credit balance, not 0, when the refresh fails on boot data", async () => {
			// Boot seeds quotaInfo without credit_balance or billing_cycle_start.
			const { credit_balance, billing_cycle_start, ...boot } = QUOTA;
			useUserStore().quotaInfo = boot;
			api.billing.getQuotaStatus.mockRejectedValue(new Error("offline"));
			const { wrapper } = await mountUsage();
			expect(wrapper.get(".extra-card .card-value").text()).toBe("\u2014");
		});

		it("counts members at their limit from one users call", async () => {
			const { wrapper } = await mountUsage();
			expect(api.users.list).toHaveBeenCalledTimes(1);
			expect(api.users.list).toHaveBeenCalledWith("Active", 100, 0);
			expect(wrapper.text()).toContain("1 member at their limit");
		});

		it("tells the spend table which members are at their limit", async () => {
			const atLimit = { monthly_credit_limit: 5, credits_used_this_month: 5 };
			api.users.list.mockResolvedValue({
				users: [{ user_id: ASHA, ...atLimit }, { user_id: BINA, monthly_credit_limit: 0 }, atLimit],
				pagination: { has_more: false },
			});
			const { wrapper } = await mountUsage();
			expect(table(wrapper).props("membersAtLimitIds")).toEqual([ASHA]);
		});

		it("shows a lower bound when more members exist than one page holds", async () => {
			const atLimit = { monthly_credit_limit: 5, credits_used_this_month: 5 };
			api.users.list.mockResolvedValue({
				users: [atLimit, atLimit, atLimit, { monthly_credit_limit: 0 }],
				pagination: { has_more: true },
			});
			const { wrapper } = await mountUsage();
			expect(wrapper.text()).toContain("3+ members at their limit");
		});

		it("hides the tile when the page has more behind it and none are at their limit", async () => {
			api.users.list.mockResolvedValue({ users: [{ monthly_credit_limit: 0 }], pagination: { has_more: true } });
			const { wrapper } = await mountUsage();
			expect(wrapper.find('[data-test="members-at-limit"]').exists()).toBe(false);
		});

		it("leaves the tile out when the members call fails", async () => {
			api.users.list.mockRejectedValue(new Error("boom"));
			const { wrapper } = await mountUsage();
			expect(wrapper.find('[data-test="members-at-limit"]').exists()).toBe(false);
			expect(hero(wrapper).exists()).toBe(true);
		});
	});

	describe("periods", () => {
		it("gives the selected period's window to the plan section and the spend table", async () => {
			const { wrapper } = await mountUsage();
			for (const part of [hero(wrapper), table(wrapper)]) {
				expect(part.props("window")).toEqual(CYCLE);
				expect(part.props("previous")).toBe(false);
			}
			await showPrevious(wrapper);
			for (const part of [hero(wrapper), table(wrapper)]) {
				expect(part.props("window")).toEqual(PREVIOUS);
				expect(part.props("previous")).toBe(true);
			}
			expect(api.analytics.getData).toHaveBeenCalledTimes(1);
		});

		it("asks for the conversations of the window on screen", async () => {
			const { wrapper } = await mountUsage();
			expect(api.analytics.getConversations).toHaveBeenCalledWith(CYCLE.start, CYCLE.end, {
				limit: 50,
				offset: 0,
			});
			await showPrevious(wrapper);
			expect(api.analytics.getConversations).toHaveBeenCalledWith(PREVIOUS.start, PREVIOUS.end, {
				limit: 50,
				offset: 0,
			});
			expect(titles(table(wrapper).props("conversations"))).toEqual([`all from ${PREVIOUS.start}`]);
		});

		it("appends the next page when the table asks for more", async () => {
			api.analytics.getConversations.mockImplementation(async (start, end, { user, offset }) => ({
				...page(user ? "theirs" : `page ${offset}`),
				pagination: { limit: 50, offset, has_more: !offset },
			}));
			const { wrapper } = await mountUsage();
			expect(table(wrapper).props("hasMore")).toBe(true);
			table(wrapper).vm.$emit("load-more");
			await flushPromises();
			expect(titles(table(wrapper).props("conversations"))).toEqual(["page 0", "page 50"]);
			expect(table(wrapper).props("hasMore")).toBe(false);
		});
	});

	describe("the selected person", () => {
		it("loads their top three apart from the Conversation view's list", async () => {
			const { wrapper } = await mountUsage();
			expect(personCalls()).toEqual([[CYCLE.start, CYCLE.end, { user: ASHA, limit: 3 }]]);
			expect(titles(table(wrapper).props("personConversations"))).toEqual([`${ASHA} from ${CYCLE.start}`]);
			expect(titles(table(wrapper).props("conversations"))).toEqual([`all from ${CYCLE.start}`]);
		});

		it("loads again for another window", async () => {
			const { wrapper } = await mountUsage();
			await showPrevious(wrapper);
			expect(personCalls().at(-1)).toEqual([PREVIOUS.start, PREVIOUS.end, { user: ASHA, limit: 3 }]);
			expect(personCalls()).toHaveLength(2);
		});

		it("drops the last person's list as soon as another is selected", async () => {
			api.analytics.getConversations.mockImplementation((start, end, { user }) =>
				user === BINA ? new Promise(() => {}) : Promise.resolve(page("Asha's")),
			);
			const { wrapper } = await mountUsage();
			await selectRow(wrapper, 1);
			expect(table(wrapper).props("personConversations")).toBeNull();
		});

		it("shows loading, then only the person now selected", async () => {
			const replies = { [ASHA]: deferred(), [BINA]: deferred() };
			api.analytics.getConversations.mockImplementation((start, end, { user }) =>
				user ? replies[user].promise : Promise.resolve(page()),
			);
			const { wrapper } = await mountUsage();
			await selectRow(wrapper, 1);
			expect(table(wrapper).props("personConversations")).toBeNull();
			replies[BINA].resolve(page("Bina's"));
			await flushPromises();
			replies[ASHA].resolve(page("Asha's"));
			await flushPromises();
			expect(titles(table(wrapper).props("personConversations"))).toEqual(["Bina's"]);
		});

		it("ignores the late failure of an earlier selection", async () => {
			const earlier = deferred();
			api.analytics.getConversations.mockImplementation((start, end, { user }) =>
				user === ASHA ? earlier.promise : Promise.resolve(page("Bina's")),
			);
			const { wrapper } = await mountUsage();
			await selectRow(wrapper, 1);
			earlier.reject(new Error("late"));
			await flushPromises();
			expect(table(wrapper).props("personConversationsFailed")).toBe(false);
			expect(titles(table(wrapper).props("personConversations"))).toEqual(["Bina's"]);
		});

		it.each([
			["a rejected call", () => Promise.reject(new Error("boom"))],
			["an error reply", () => Promise.resolve({ error: "boom" })],
		])("says their conversations failed after %s, never that there are none", async (_, failure) => {
			api.analytics.getConversations.mockImplementation((start, end, { user }) =>
				user === ASHA ? failure() : Promise.resolve(page()),
			);
			const { wrapper } = await mountUsage();
			expect(table(wrapper).props("personConversationsFailed")).toBe(true);
			expect(table(wrapper).props("personConversations")).toBeNull();
			expect(wrapper.find(".retry-btn").exists()).toBe(false);

			await selectRow(wrapper, 1);
			expect(table(wrapper).props("personConversationsFailed")).toBe(false);
		});

		it("asks for no one's when the row is not a person", async () => {
			api.analytics.getData.mockResolvedValue(reply(win({ spenders: [flowSpender()] })));
			await mountUsage();
			// The Conversation view's list, and no other.
			expect(api.analytics.getConversations).toHaveBeenCalledTimes(1);
			expect(personCalls()).toEqual([]);
		});
	});

	describe("Flow", () => {
		const withFlow = win({ spenders: [flowSpender(), person()] });
		const previousWithFlow = { ...PREVIOUS, spenders: [flowSpender()] };

		it("passes Flow's status on once it is known", async () => {
			const status = deferred();
			api.flow.getStatus.mockReturnValue(status.promise);
			const { wrapper } = await mountUsage();
			expect(table(wrapper).props("flowState")).toBeNull();
			expect(hero(wrapper).props("flowConnected")).toBe(false);

			status.resolve({ flow: true, using_fac_cloud: true });
			await flushPromises();
			expect(table(wrapper).props("flowState")).toEqual({ flow: true, using_fac_cloud: true });
			expect(hero(wrapper).props("flowConnected")).toBe(true);
		});

		it("does not count an installed but unconnected Flow as connected", async () => {
			api.flow.getStatus.mockResolvedValue({ flow: true, using_fac_cloud: false });
			const { wrapper } = await mountUsage();
			expect(hero(wrapper).props("flowConnected")).toBe(false);
		});

		it("asks for the runs of a window that has a Flow row", async () => {
			api.analytics.getData.mockResolvedValue(reply(withFlow, previousWithFlow));
			const runs = deferred();
			api.analytics.getFlowRuns.mockReturnValueOnce(runs.promise);
			const { wrapper } = await mountUsage();
			expect(api.analytics.getFlowRuns).toHaveBeenCalledWith(withFlow.start, withFlow.end);
			expect(table(wrapper).props("flowRuns")).toBeNull();

			runs.resolve([{ agent: "frappe/Assistant", runs: 9 }]);
			await flushPromises();
			expect(table(wrapper).props("flowRuns")).toEqual([{ agent: "frappe/Assistant", runs: 9 }]);
		});

		it("asks for none when no Flow row would show them", async () => {
			await mountUsage();
			expect(api.analytics.getFlowRuns).not.toHaveBeenCalled();
		});

		it("drops the runs of an earlier window", async () => {
			api.analytics.getData.mockResolvedValue(reply(withFlow, previousWithFlow));
			const earlier = deferred();
			const current = deferred();
			api.analytics.getFlowRuns.mockReturnValueOnce(earlier.promise).mockReturnValueOnce(current.promise);
			const { wrapper } = await mountUsage();
			await showPrevious(wrapper);
			expect(api.analytics.getFlowRuns).toHaveBeenLastCalledWith(PREVIOUS.start, PREVIOUS.end);
			expect(table(wrapper).props("flowRuns")).toBeNull();

			current.resolve([{ agent: "previous", runs: 1 }]);
			await flushPromises();
			earlier.resolve([{ agent: "cycle", runs: 2 }]);
			await flushPromises();
			expect(table(wrapper).props("flowRuns")).toEqual([{ agent: "previous", runs: 1 }]);
		});

		it("says the runs failed, never that there are none, until the next try", async () => {
			api.analytics.getData.mockResolvedValue(reply(withFlow, previousWithFlow));
			api.analytics.getFlowRuns.mockRejectedValueOnce(new Error("boom")).mockReturnValue(new Promise(() => {}));
			const { wrapper } = await mountUsage();
			expect(table(wrapper).props("flowRunsFailed")).toBe(true);
			expect(table(wrapper).props("flowRuns")).toBeNull();

			await showPrevious(wrapper);
			expect(table(wrapper).props("flowRunsFailed")).toBe(false);
		});
	});

	describe("a conversation list that fails", () => {
		const down = () => Promise.reject(new Error("Conversations are down"));

		it.each([
			["a rejected call", down],
			["an error reply", () => Promise.resolve({ error: "Conversations are down" })],
		])("leaves the plan section and the table in place after %s", async (_, failure) => {
			mockList(failure);
			const { wrapper } = await mountUsage();
			expect(hero(wrapper).exists()).toBe(true);
			expect(table(wrapper).props("window")).toEqual(CYCLE);
			expect(table(wrapper).props("conversationsFailed")).toBe(true);
			expect(wrapper.find(".retry-btn").exists()).toBe(false);
		});

		it("asks again from the Conversation view", async () => {
			let attempts = 0;
			mockList(() => (attempts++ ? Promise.resolve(page("back")) : down()));
			const { wrapper } = await mountUsage();
			await openConversationView(wrapper);
			expect(wrapper.text()).toContain("Couldn't load conversations.");

			await retryList(wrapper);
			expect(wrapper.text()).not.toContain("Couldn't load conversations.");
			expect(titles(table(wrapper).props("conversations"))).toEqual(["back"]);
			expect(api.analytics.getData).toHaveBeenCalledTimes(1);
		});

		it("keeps the rows when a further page fails, and asks for that page again", async () => {
			let failNext = true;
			mockList(({ offset }) => {
				if (offset && failNext) {
					failNext = false;
					return down();
				}
				return Promise.resolve({ ...page(`page ${offset}`), pagination: { limit: 50, offset, has_more: !offset } });
			});
			const { wrapper } = await mountUsage();
			await openConversationView(wrapper);
			table(wrapper).vm.$emit("load-more");
			await flushPromises();
			expect(titles(table(wrapper).props("conversations"))).toEqual(["page 0"]);
			expect(table(wrapper).props("conversationsFailed")).toBe(true);
			expect(hero(wrapper).exists()).toBe(true);

			await retryList(wrapper);
			expect(titles(table(wrapper).props("conversations"))).toEqual(["page 0", "page 50"]);
			expect(table(wrapper).props("conversationsFailed")).toBe(false);
		});

		it("is forgotten when another period is shown", async () => {
			let attempts = 0;
			mockList(() => (attempts++ ? new Promise(() => {}) : down()));
			const { wrapper } = await mountUsage();
			await showPrevious(wrapper);
			expect(table(wrapper).props("conversationsFailed")).toBe(false);
		});

		it("leaves an open conversation and its Back usable", async () => {
			// The person's panel offers their conversations while everyone's list is still loading.
			const list = deferred();
			mockList(() => list.promise);
			api.analytics.getMessageCredits.mockResolvedValue({ conversation_id: "theirs", messages: [] });
			const { wrapper } = await mountUsage();
			await wrapper.get('[data-test="conversation"]').trigger("click");
			await flushPromises();

			list.reject(new Error("Conversations are down"));
			await flushPromises();
			expect(wrapper.find(".retry-btn").exists()).toBe(false);

			wrapper.findComponent(ConversationDrillDown).vm.$emit("back");
			await flushPromises();
			expect(table(wrapper).element.style.display).toBe("");
			expect(hero(wrapper).exists()).toBe(true);
		});
	});

	describe("a conversation that cannot be opened", () => {
		it.each([
			["a rejected call", () => Promise.reject(new Error("Not found"))],
			["an error reply", () => Promise.resolve({ error: "Not found" })],
		])("is reported and leaves the page in place after %s", async (_, failure) => {
			api.analytics.getMessageCredits.mockImplementation(failure);
			const { toasts } = useToast();
			toasts.value = [];
			const { wrapper } = await mountUsage();
			await wrapper.get('[data-test="conversation"]').trigger("click");
			await flushPromises();
			expect(toasts.value.map((toast) => toast.message)).toEqual(["Not found"]);
			expect(hero(wrapper).exists()).toBe(true);
			expect(table(wrapper).exists()).toBe(true);
			expect(wrapper.find(".retry-btn").exists()).toBe(false);
		});
	});

	describe("states", () => {
		it("keeps the band, with Buy credits, while loading", async () => {
			api.analytics.getData.mockReturnValue(new Promise(() => {}));
			const { wrapper } = await mountUsage();
			expect(wrapper.text()).toContain("Loading usage data...");
			expect(wrapper.find(".credits-band").exists()).toBe(true);
			expect(wrapper.find('[data-test="buy-credits"]').exists()).toBe(true);
			expect(hero(wrapper).exists()).toBe(false);
		});

		it("keeps the band, with Buy credits, when analytics fails, and retries", async () => {
			api.analytics.getData.mockResolvedValueOnce({ error: "Analytics are down" });
			const { wrapper } = await mountUsage();
			expect(wrapper.text()).toContain("Analytics are down");
			expect(wrapper.find(".credits-band").exists()).toBe(true);
			expect(wrapper.find('[data-test="buy-credits"]').exists()).toBe(true);
			expect(table(wrapper).exists()).toBe(false);

			await wrapper.get(".retry-btn").trigger("click");
			await flushPromises();
			expect(api.analytics.getData).toHaveBeenCalledTimes(2);
			expect(table(wrapper).props("window")).toEqual(CYCLE);
		});

		it("says so when FAC Cloud sends no breakdown", async () => {
			api.analytics.getData.mockResolvedValue({ summary: {} });
			const { wrapper } = await mountUsage();
			expect(wrapper.text()).toContain("Usage details aren't available from FAC Cloud right now");
			expect(wrapper.find(".credits-band").exists()).toBe(true);
			expect(wrapper.find('[data-test="buy-credits"]').exists()).toBe(true);
			expect(table(wrapper).exists()).toBe(false);
			expect(api.analytics.getConversations).not.toHaveBeenCalled();
		});

		it("comes back from a conversation to the table as it was left", async () => {
			api.analytics.getMessageCredits.mockResolvedValue({ conversation_id: "c1", messages: [] });
			const { wrapper } = await mountUsage();
			await selectRow(wrapper, 1);
			const spend = table(wrapper).element;

			table(wrapper).vm.$emit("select-conversation", "c1");
			await flushPromises();
			expect(api.analytics.getMessageCredits).toHaveBeenCalledWith("c1");
			expect(wrapper.emitted("drilling").at(-1)).toEqual([true]);
			expect(spend.style.display).toBe("none");
			expect(hero(wrapper).exists()).toBe(false);

			wrapper.findComponent(ConversationDrillDown).vm.$emit("back");
			await flushPromises();
			expect(table(wrapper).element).toBe(spend);
			expect(spend.style.display).toBe("");
			const order = wrapper.findAll(".spend-table tbody tr");
			const open = order.findIndex((tr) => tr.attributes("data-test") === "detail-row");
			expect(order[open - 1].text()).toContain("Bina Shah");
		});
	});
});
