import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/api/client", () => ({
	api: {
		analytics: { getMyUsage: vi.fn(), getConversations: vi.fn() },
		billing: { getQuotaStatus: vi.fn() },
		users: { getMyCreditStatus: vi.fn() },
	},
}));

import { api } from "@/api/client";
import { useUserStore } from "@/stores/userStore";
import { testRouter } from "@/test-utils/router";
import MyUsage from "./MyUsage.vue";

const QUOTA = { quota_used: 2500, quota_total: 10000, billing_cycle_start: "2026-10-05", credit_balance: 0 };
const NOTICE = "Usage details aren't available from FAC Cloud right now";
const FLOW_LINE = "Flow is billed to the site, so it isn't counted here.";

// The one spender get_my_usage leaves in a window: the member's own, with no name.
const own = (sources, models) => ({
	kind: "person",
	user_id: "asha@example.com",
	credits: Object.values(sources).reduce((total, credits) => total + credits, 0),
	groups: { chat: Object.values(sources).reduce((total, credits) => total + credits, 0) },
	sources,
	models,
	daily: {},
});

// A member's windows carry dates and their spender only: no "used", no "quota".
const CYCLE = {
	start: "2026-12-14",
	end: "2026-12-27",
	spenders: [own({ "Memory Extraction": 200, Chat: 1100 }, { "claude-sonnet-5": 1300 })],
};
const PREVIOUS = {
	start: "2026-11-14",
	end: "2026-12-13",
	spenders: [own({ Chat: 640 }, { "claude-haiku-4-5": 640 })],
};

const payload = ({ cycle = CYCLE, previous = PREVIOUS, ...over } = {}) => ({
	breakdown: { cycle, previous },
	flow: false,
	...over,
});

const EMPTY_STATE = /No (recorded )?credits/;

async function mountUsage({ period = "cycle" } = {}) {
	const wrapper = mount(MyUsage, { props: { period }, global: { plugins: [testRouter()] } });
	await flushPromises();
	return wrapper;
}

const band = (wrapper) => wrapper.find(".my-credits-band");
const card = (wrapper) => wrapper.find('[data-test="my-spend"]');
/** Each bar as "label value". */
const bars = (wrapper) =>
	card(wrapper)
		.findAll('[data-test="bar"]')
		.map((bar) => `${bar.find(".bar-label").text()} ${bar.find(".bar-value").text()}`);
const button = (wrapper, text) => wrapper.findAll("button").find((b) => b.text() === text);

describe("MyUsage", () => {
	beforeEach(() => {
		setActivePinia(createPinia());
		vi.clearAllMocks();
		const store = useUserStore();
		store.quotaInfo = QUOTA;
		store.myCreditStatus = null;
		api.billing.getQuotaStatus.mockResolvedValue(QUOTA);
		api.users.getMyCreditStatus.mockResolvedValue({ has_individual_limit: false });
		api.analytics.getMyUsage.mockResolvedValue(payload());
	});

	it("keeps the credits band and offers Retry when the usage call fails", async () => {
		api.analytics.getMyUsage.mockRejectedValueOnce(new Error("AR is unreachable"));
		const wrapper = await mountUsage();
		expect(wrapper.text()).toContain("AR is unreachable");
		expect(band(wrapper).text()).toContain("This month");
		// A failed load says nothing about what was used.
		expect(wrapper.text()).not.toMatch(EMPTY_STATE);

		await button(wrapper, "Retry").trigger("click");
		await flushPromises();
		expect(api.analytics.getMyUsage).toHaveBeenCalledTimes(2);
		expect(wrapper.text()).not.toContain("AR is unreachable");
		expect(card(wrapper).exists()).toBe(true);
		expect(band(wrapper).exists()).toBe(true);
	});

	it("claims nothing about the period while it loads", async () => {
		api.analytics.getMyUsage.mockReturnValue(new Promise(() => {}));
		const wrapper = await mountUsage({ period: "previous" });
		expect(wrapper.text()).toContain("Loading usage data...");
		expect(wrapper.text()).not.toContain("used");
		expect(wrapper.text()).not.toContain(NOTICE);
	});

	it("shows where this cycle's credits went, by what for and by model", async () => {
		const wrapper = await mountUsage();
		expect(band(wrapper).exists()).toBe(true);
		expect(card(wrapper).find("h2").text()).toBe("Where my credits went");
		expect(bars(wrapper)).toEqual(["Chat 1,100", "Memory 200"]);

		await button(wrapper, "Model").trigger("click");
		expect(bars(wrapper)).toEqual(["Claude Sonnet 5 1,300"]);
		await button(wrapper, "What for").trigger("click");
		expect(bars(wrapper)).toEqual(["Chat 1,100", "Memory 200"]);
		expect(api.analytics.getMyUsage).toHaveBeenCalledTimes(1);
	});

	it("shows only the member's own total for the previous month", async () => {
		const wrapper = await mountUsage({ period: "previous" });
		expect(band(wrapper).exists()).toBe(false);
		const total = wrapper.find('[data-test="my-total"]').text();
		expect(total).toContain("Nov 14, 2026 to Dec 13, 2026");
		expect(total).toContain("640 credits used");
		expect(bars(wrapper)).toEqual(["Chat 640"]);

		await wrapper.setProps({ period: "cycle" });
		expect(band(wrapper).exists()).toBe(true);
		expect(wrapper.find('[data-test="my-total"]').exists()).toBe(false);
		expect(bars(wrapper)).toEqual(["Chat 1,100", "Memory 200"]);
		// One payload holds both windows.
		expect(api.analytics.getMyUsage).toHaveBeenCalledTimes(1);
	});

	it("says one credit in the singular", async () => {
		const previous = { ...PREVIOUS, spenders: [own({ Chat: 1 }, { "claude-haiku-4-5": 1 })] };
		api.analytics.getMyUsage.mockResolvedValue(payload({ previous }));
		const wrapper = await mountUsage({ period: "previous" });
		expect(wrapper.find('[data-test="my-total"]').text()).toMatch(/1 credit used$/);
	});

	it("shows no plan figure, unaccounted credits or conversations to a member", async () => {
		// get_my_usage strips "used" and "quota"; this keeps the view from printing them if one slips through.
		const cycle = { ...CYCLE, used: 987654, quota: 876543 };
		api.analytics.getMyUsage.mockResolvedValue(payload({ cycle }));
		const wrapper = await mountUsage();
		expect(bars(wrapper)).toHaveLength(2);
		const text = wrapper.text();
		for (const figure of ["987,654", "876,543", "986,354", "Not itemised", "onversation"]) {
			expect(text).not.toContain(figure);
		}
		expect(api.analytics.getConversations).not.toHaveBeenCalled();
	});

	it("says Flow is not counted only when the site has Flow", async () => {
		api.analytics.getMyUsage.mockResolvedValue(payload({ flow: true }));
		expect(card(await mountUsage()).text()).toContain(FLOW_LINE);

		api.analytics.getMyUsage.mockResolvedValue(payload({ flow: false }));
		const without = await mountUsage();
		expect(bars(without)).toHaveLength(2);
		expect(without.text()).not.toContain(FLOW_LINE);
	});

	it.each([
		// The band above reads the plan's counter, which can hold credits no record does.
		["cycle", "No recorded credits since Dec 14, 2026"],
		["previous", "No credits used between Nov 14, 2026 and Dec 13, 2026"],
	])("says nothing was used with the dates of the %s window", async (period, sentence) => {
		const empty = payload({
			cycle: { ...CYCLE, spenders: [] },
			previous: { ...PREVIOUS, spenders: [] },
		});
		api.analytics.getMyUsage.mockResolvedValue(empty);
		const wrapper = await mountUsage({ period });
		expect(card(wrapper).text()).toContain(sentence);
		expect(button(wrapper, "Model")).toBeUndefined();
	});

	it.each([
		["FAC Cloud sends no breakdown", null],
		// _own_window sends null dates for a window AR left out.
		["a window has no dates", { cycle: { start: null, end: null, spenders: [] }, previous: PREVIOUS }],
	])("shows a notice and no usage claim when %s", async (_case, breakdown) => {
		api.analytics.getMyUsage.mockResolvedValue({ breakdown, flow: true });
		const wrapper = await mountUsage();
		expect(wrapper.text()).toContain(NOTICE);
		expect(band(wrapper).exists()).toBe(true);
		expect(card(wrapper).exists()).toBe(false);
		expect(wrapper.text()).not.toMatch(EMPTY_STATE);
		expect(wrapper.text()).not.toContain(FLOW_LINE);
	});
});
