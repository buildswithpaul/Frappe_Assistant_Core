import { mount } from "@vue/test-utils";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryHistory, createRouter } from "vue-router";
import UsageHero from "./UsageHero.vue";
import { NOW, person, win } from "./usageFixtures";

const router = createRouter({
	history: createMemoryHistory(),
	routes: [
		{ path: "/", component: { template: "<div />" } },
		{ path: "/settings/users", component: { template: "<div />" } },
	],
});

const hero = (window, props = {}) =>
	mount(UsageHero, { props: { window, ...props }, global: { plugins: [router] } });

const legend = (wrapper) => wrapper.findAll('[data-test="legend-label"]').map((el) => el.text());
/** Each bar segment's title and width in percent. */
const segments = (wrapper) =>
	wrapper
		.findAll('[data-test="segment"]')
		.map((el) => [el.attributes("title"), Math.round(parseFloat(el.element.style.width) * 100) / 100]);

const mixed = (groups) =>
	person({ groups, daily: {}, credits: Object.values(groups).reduce((a, b) => a + b, 0) });
// AR sends no counter or quota for last month.
const lastMonth = () => win({ start: "2026-11-14", end: "2026-12-13", used: undefined, quota: undefined });

describe("UsageHero", () => {
	beforeAll(async () => {
		router.push("/");
		await router.isReady();
	});
	// Days left and the forecast move with the clock, so pin it.
	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(NOW);
	});
	afterEach(() => vi.useRealTimers());

	it("says what is used, when it resets and where the pace ends", () => {
		const wrapper = hero(win());
		const text = wrapper.text();
		expect(text).toContain("Dec 14, 2026 to Jan 14, 2027, 18 days left");
		expect(text).toContain("1,400 of 5,000 plan credits used");
		expect(text).toContain("On pace for about 3,200 by Jan 14, 2027, at 100 a day.");
		expect(wrapper.find('[data-test="banner"]').exists()).toBe(false);
	});

	it("draws the bar and names every part in bar order", () => {
		const groups = { background: 100, workflows: 200, keys: 300, flow: 400, chat: 500 };
		const wrapper = hero(win({ used: 2000, spenders: [mixed(groups)] }));
		expect(legend(wrapper)).toEqual(["Chat", "Flow", "API keys", "Workflows", "Background", "Not itemised"]);
		expect(segments(wrapper)).toEqual([
			["Chat: 500 credits", 10],
			["Flow: 400 credits", 8],
			["API keys: 300 credits", 6],
			["Workflows: 200 credits", 4],
			["Background: 100 credits", 2],
			["Not itemised: 500 credits", 10],
		]);
		expect(wrapper.get(".hero-headline").text()).toContain("of 5,000 plan credits used · 3,000 left");
		expect(legend(wrapper)).not.toContain("Left");
		// The dot goes to the next line with its figure, never stays behind on its own.
		expect(wrapper.get('[data-test="left"]').classes()).toContain("hero-left");
	});

	it("keeps a connected Flow in the legend at zero", () => {
		expect(legend(hero(win()))).toEqual(["Chat", "Not itemised"]);
		const wrapper = hero(win(), { flowConnected: true });
		expect(legend(wrapper)).toEqual(["Chat", "Flow", "Not itemised"]);
		expect(segments(wrapper).map(([title]) => title)).not.toContain("Flow: 0 credits");
	});

	it("keeps extra credits and member limits in the plan card's bottom rows", () => {
		const wrapper = hero(win(), { creditBalance: 4000, membersAtLimit: 2 });
		expect(wrapper.find(".hero-card .extra-card.inline").exists()).toBe(true);
		expect(wrapper.find('.hero-card [data-test="members-at-limit"].inline').exists()).toBe(true);
		expect(wrapper.find(".hero-side").exists()).toBe(false);
	});

	it("shows its warning as a soft notice", () => {
		const banner = hero(win({ used: 5000 })).get('[data-test="banner"]');
		expect(banner.classes()).toContain("ql-notice-danger");
	});

	it("warns when the pace runs the plan out, naming what covers the rest", () => {
		const banner = (props, over = {}) =>
			hero(win({ quota: 2000, ...over }), props)
				.get('[data-test="banner"]')
				.text();
		const lead = "At this pace the plan credits run out in about 6 days.";
		expect(banner({ creditBalance: 4000 })).toBe(`${lead} Your 4,000 extra credits are used after that.`);
		expect(banner({ creditBalance: 0 })).toBe(
			`${lead} Chat stops until Jan 14, 2027 unless you add credits.`,
		);
		expect(banner({ creditBalance: 0, flowConnected: true })).toBe(
			`${lead} Chat and Flow stop until Jan 14, 2027 unless you add credits.`,
		);
		// Boot data carries no balance, so nothing is claimed about what happens next.
		expect(banner({})).toBe(lead);
		expect(banner({}, { quota: 1450 })).toBe("At this pace the plan credits run out in about a day.");
	});

	it("does not let extra credits that fall short of the pace read as enough", () => {
		// 2,000 plan credits and a projection of 3,200: 1,200 short.
		const banner = (creditBalance) =>
			hero(win({ quota: 2000 }), { creditBalance })
				.get('[data-test="banner"]')
				.text();
		const lead = "At this pace the plan credits run out in about 6 days.";
		const short = "used after that, but won't cover the rest of the cycle at this pace.";
		expect(banner(50)).toBe(`${lead} Your 50 extra credits are ${short}`);
		expect(banner(1199)).toBe(`${lead} Your 1,199 extra credits are ${short}`);
		expect(banner(1200)).toBe(`${lead} Your 1,200 extra credits are used after that.`);
		expect(banner(1)).toBe(`${lead} Your 1 extra credit is ${short}`);
	});

	it("promises nothing about extra credits once a used-up cycle is overdue", () => {
		// An unpaid cycle does not roll, and payments may refuse such a subscription its prepaid balance.
		for (const creditBalance of [3200, 0]) {
			const overdue = win({ start: "2026-10-14", used: 5000 });
			const wrapper = hero(overdue, { creditBalance, flowConnected: true });
			expect(wrapper.get('[data-test="banner"]').text()).toBe("This cycle's plan credits are used up.");
		}
	});

	it("says when the plan credits are used up", () => {
		const wrapper = (props) => hero(win({ used: 5000 }), props);
		const banner = (props) => wrapper(props).get('[data-test="banner"]').text();
		const lead = "This cycle's plan credits are used up.";
		expect(banner({ creditBalance: 3200 })).toBe(`${lead} Chat is running on your 3,200 extra credits.`);
		expect(banner({ creditBalance: 3200, flowConnected: true })).toBe(
			`${lead} Chat and Flow are running on your 3,200 extra credits.`,
		);
		expect(banner({ creditBalance: 0 })).toBe(`${lead} Add credits to carry on.`);
		expect(banner({})).toBe(lead);
		expect(wrapper({}).text()).not.toContain("On pace");
		expect(wrapper({}).find('[data-test="left"]').exists()).toBe(false);
	});

	it("counts a single extra credit in the singular", () => {
		const banner = (props) =>
			hero(win({ used: 5000 }), props)
				.get('[data-test="banner"]')
				.text();
		const lead = "This cycle's plan credits are used up.";
		expect(banner({ creditBalance: 1 })).toBe(`${lead} Chat is running on your 1 extra credit.`);
		expect(banner({ creditBalance: 1.2, flowConnected: true })).toBe(
			`${lead} Chat and Flow are running on your 1 extra credit.`,
		);
	});

	// A repeat gateway sign-up, or a subscription made while the Free plan is off, has a quota of 0
	// beside a cycle start, so FAC Cloud sends both the counter and the 0.
	it("warns that a plan of 0 credits includes none, and what carries on", () => {
		const wrapper = (props, over = {}) => hero(win({ used: 0, quota: 0, spenders: [], ...over }), props);
		const banner = (props, over) => wrapper(props, over).get('[data-test="banner"]').text();
		const lead = "Your plan includes no credits.";
		expect(banner({ creditBalance: 0 })).toBe(`${lead} Add credits to carry on.`);
		expect(banner({ creditBalance: 300 })).toBe(`${lead} Chat is running on your 300 extra credits.`);
		expect(banner({ creditBalance: 300, flowConnected: true })).toBe(
			`${lead} Chat and Flow are running on your 300 extra credits.`,
		);
		// Any balance above zero is still spent, so chat is not said to need more.
		expect(banner({ creditBalance: 0.4 })).toBe(lead);
		expect(banner({})).toBe(lead);
		expect(banner({ creditBalance: 0 }, { start: "2026-10-14" })).toBe(lead);
		expect(wrapper({}).text()).toContain("0 credits used");
		expect(wrapper({}).text()).not.toContain(" of ");
	});

	it("shows no plan figure on an unlimited plan", () => {
		const wrapper = hero(win({ quota: -1 }));
		const text = wrapper.text();
		expect(text).toContain("1,400 credits used, unlimited plan");
		expect(text).not.toContain(" of ");
		expect(text).not.toContain("On pace");
		expect(wrapper.find('[data-test="banner"]').exists()).toBe(false);
		expect(wrapper.find('[data-test="left"]').exists()).toBe(false);
		// The bar is split over what was used: 1300 of 1400 is Chat.
		expect(segments(wrapper)[0]).toEqual(["Chat: 1,300 credits", 92.86]);
	});

	it("says only what was used when there is no counter", () => {
		const wrapper = hero(win({ used: undefined, quota: undefined }));
		const text = wrapper.text();
		expect(text).toContain("1,300 credits used");
		expect(text).not.toContain(" of ");
		expect(text).not.toContain("unlimited");
		expect(text).not.toContain("On pace");
		expect(text).not.toContain("Not itemised");
		expect(segments(wrapper)).toEqual([["Chat: 1,300 credits", 100]]);
	});

	it("shows the three reconcile cases", () => {
		// The rows record 1300.
		expect(hero(win({ used: 1440 })).text()).toContain("Not itemised");
		const over = hero(win({ used: 800 })).text();
		expect(over).toContain("800 of 5,000");
		expect(over).toContain("100%"); // the legend shows shares, not credits
		expect(over).not.toContain("1,300");
		expect(over).not.toContain("Not itemised");
		expect(hero(win({ used: 1300 })).text()).not.toContain("Not itemised");
	});

	it("keeps the rows' proportions across a counter smaller than the rows", () => {
		const wrapper = hero(win({ used: 800, spenders: [mixed({ chat: 975, flow: 325 })] }));
		expect(segments(wrapper)).toEqual([
			["Chat: 75%", 12],
			["Flow: 25%", 4],
		]);
		expect(wrapper.text()).toContain("75%");
		expect(wrapper.text()).not.toContain("975");
	});

	it("never reads a group with credits as 0%", () => {
		const spenders = [mixed({ chat: 9962, workflows: 38 })];
		const legendOf = (used) =>
			hero(win({ used, spenders }), { flowConnected: true })
				.findAll(".legend-item")
				.map((el) => el.text().replace(/\s+/g, " "));
		// The counter is below the rows, so the legend and the bar give shares only.
		expect(legendOf(800)).toContain("Workflows<1%");
		expect(segments(hero(win({ used: 800, spenders }))).map(([title]) => title)).toContain("Workflows: <1%");
		// A connected Flow with no credits is still 0%.
		expect(legendOf(800)).toContain("Flow0%");
		// Credits and share side by side.
		expect(legendOf(10000)).toContain("Workflows38<1%");
	});

	it("drops days left and the forecast once the cycle is overdue", () => {
		const text = hero(win({ start: "2026-10-14" })).text();
		expect(text).toContain("Since Oct 14, 2026");
		expect(text).not.toContain("days left");
		expect(text).not.toContain("On pace");
	});

	it("shows only the dates and the total for the previous month", () => {
		const wrapper = hero(lastMonth(), { previous: true, creditBalance: 4000, membersAtLimit: 2 });
		const text = wrapper.text();
		expect(text).toContain("Nov 14, 2026 to Dec 13, 2026");
		expect(text).toContain("1,300 credits used");
		for (const absent of ["days left", "Since", "On pace", "plan credits used", "Not itemised"])
			expect(text).not.toContain(absent);
		expect(wrapper.find('[data-test="banner"]').exists()).toBe(false);
		expect(wrapper.find('[data-test="left"]').exists()).toBe(false);
		expect(legend(wrapper)).toEqual(["Chat"]);
		expect(text).toContain("4,000");
		expect(text).toContain("2 members at their limit");
	});

	it("offers credits and links members at their limit", async () => {
		const wrapper = hero(win(), { creditBalance: 4000, membersAtLimit: 1 });
		expect(wrapper.text()).toContain("4,000");
		await wrapper.get('[data-test="buy-credits"]').trigger("click");
		expect(wrapper.emitted("buy-credits")).toHaveLength(1);
		const card = wrapper.get('[data-test="members-at-limit"]');
		expect(card.text()).toContain("1 member at their limit");
		expect(card.get("a").attributes("href")).toMatch(/\/settings\/users$/);
		expect(hero(win()).find('[data-test="members-at-limit"]').exists()).toBe(false);
	});
});
