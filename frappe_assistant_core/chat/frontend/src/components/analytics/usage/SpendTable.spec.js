import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createMemoryHistory, createRouter } from "vue-router";
import ConversationList from "@/components/analytics/ConversationList.vue";
import SpendTable from "./SpendTable.vue";
import Sparkline from "./Sparkline.vue";
import { person, win } from "./usageFixtures";

const Blank = { template: "<div />" };
const router = createRouter({
	history: createMemoryHistory(),
	routes: [
		{ path: "/", component: Blank },
		{ path: "/settings/users", component: Blank },
		{ path: "/connections/flow/setup", name: "connections-flow", component: Blank },
	],
});

const table = (window, props = {}) =>
	mount(SpendTable, { props: { window, ...props }, global: { plugins: [router] } });

/** A spender whose credits, groups, sources and models agree, as AR's do. */
const spender = (kind, groups, over = {}) => {
	const credits = Object.values(groups).reduce((a, b) => a + b, 0);
	return person({
		kind,
		user_id: null,
		full_name: undefined,
		credits,
		groups,
		sources: { API: credits },
		models: { "claude-haiku-4-5": credits },
		daily: {},
		...over,
	});
};
const ravi = () =>
	spender("person", { chat: 500, background: 200 }, {
		user_id: "Ravi@Example.com",
		full_name: "Ravi Iyer",
		sources: { Chat: 500, Classifier: 120, "Memory Extraction": 80 },
		models: { "claude-sonnet-5": 700 },
	});
const flow = () => spender("flow", { flow: 900 });
const keys = () => spender("keys", { keys: 300 });
const unassigned = () =>
	spender("unassigned", { background: 100 }, { sources: { Embedding: 60, "Document Summary": 40 } });
/** Every kind of spender, adding up to the plan's counter. */
const mixed = (over = {}) =>
	win({ used: 2000, spenders: [keys(), ravi(), unassigned(), flow()], ...over });

const rows = (wrapper) => wrapper.findAll('[data-test="row"]');
const names = (wrapper) => wrapper.findAll('[data-test="row-name"]').map((el) => el.text());
const total = (wrapper) => wrapper.get('[data-test="total"]').text();
const chips = (wrapper) => wrapper.findAll('[data-test="chip"]').map((el) => el.text());
const panel = (wrapper) => wrapper.get('[data-test="detail"]');
const chip = (wrapper, label) =>
	wrapper.findAll('[data-test="chip"]').find((el) => el.text() === label);
const select = (wrapper, name) =>
	rows(wrapper)
		.find((row) => row.text().includes(name))
		.trigger("click");
const show = (wrapper, view) => wrapper.get(`[data-test="view-${view}"]`).trigger("click");

const CONVERSATIONS = [1, 2, 3, 4].map((n) => ({
	conversation_id: `s${n}`,
	title: `Conversation ${n}`,
	user_id: "ravi@example.com",
	total_credits: 50 - n,
	message_count: 2,
	last_message_at: "2026-12-20 10:00:00",
}));

beforeAll(async () => {
	router.push("/");
	await router.isReady();
});

describe("SpendTable rows", () => {
	it("lists every spender by credits under its own name", () => {
		const wrapper = table(mixed());
		expect(names(wrapper)).toEqual(["Frappe Flow", "Ravi Iyer", "API keys", "Not tied to a member"]);
		expect(total(wrapper)).toContain("2,000");
	});

	it("names a person with no full name by their id", () => {
		const nameless = person({ full_name: null });
		expect(names(table(win({ spenders: [nameless] })))).toEqual(["asha@example.com"]);
	});

	it("filters by a chip and relabels the total", async () => {
		const wrapper = table(mixed());
		await chip(wrapper, "Background").trigger("click");
		expect(names(wrapper)).toEqual(["Ravi Iyer", "Not tied to a member"]);
		expect(total(wrapper)).toContain("Background total");
		expect(total(wrapper)).toContain("300");
		expect(chip(wrapper, "Background").attributes("aria-pressed")).toBe("true");
	});

	it("offers chips only for groups with credits, and Flow once it is connected", () => {
		expect(chips(table(win()))).toEqual(["All", "Chat"]);
		expect(chips(table(win(), { flowState: { flow: true, using_fac_cloud: true } }))).toEqual([
			"All",
			"Chat",
			"Flow",
		]);
		expect(chips(table(mixed()))).toEqual(["All", "Chat", "Flow", "API keys", "Background"]);
	});

	it("says so when the connected Flow has spent nothing", async () => {
		const wrapper = table(win(), { flowState: { flow: true, using_fac_cloud: true } });
		await chip(wrapper, "Flow").trigger("click");
		expect(wrapper.text()).toContain("No Flow credits used since Dec 14, 2026");
	});

	it("shows chips in the Spender view only", async () => {
		const wrapper = table(mixed());
		await show(wrapper, "model");
		expect(chips(wrapper)).toEqual([]);
		await show(wrapper, "conversation");
		expect(chips(wrapper)).toEqual([]);
	});

	it("can be selected from the keyboard", () => {
		const button = rows(table(mixed()))[0].get("button");
		expect(button.attributes("type")).toBe("button");
		expect(button.attributes("aria-expanded")).toBe("true");
	});
});

describe("SpendTable totals", () => {
	it("reconciles the table with the counter", () => {
		const total = (w) => table(w).get('[data-test="total"]').text();
		expect(table(win({ used: 1440 })).text()).toContain("Not itemised");
		expect(total(win({ used: 1440 }))).toContain("1,440");
		const over = table(win({ used: 800 })).text();
		expect(over).not.toContain("Not itemised");
		expect(total(win({ used: 800 }))).toContain("Recorded since Dec 14, 2026");
		expect(total(win({ used: 800 }))).toContain("1,300");
		expect(over).toContain(
			"Includes usage the plan's counter does not, such as usage from before an upgrade or a late payment.",
		);
		expect(total(win({ used: 1300 }))).toContain("Total");
	});

	it("does not total a filtered group against the counter", async () => {
		const wrapper = table(win({ used: 1440 }));
		await chip(wrapper, "Chat").trigger("click");
		expect(wrapper.text()).not.toContain("Not itemised");
		expect(total(wrapper)).toContain("1,300");
	});

	const OVER_NOTE = "Includes usage the plan's counter does not";

	it("keeps explaining recorded figures under a chip", async () => {
		const wrapper = table(win({ used: 800 }));
		await chip(wrapper, "Chat").trigger("click");
		expect(total(wrapper)).toContain("Chat total");
		expect(total(wrapper)).toContain("1,300");
		expect(wrapper.text()).toContain(OVER_NOTE);
		await show(wrapper, "conversation");
		expect(wrapper.text()).not.toContain(OVER_NOTE);
	});

	it("explains nothing where a chip leaves no figure", async () => {
		const flowState = { flow: true, using_fac_cloud: true };
		const wrapper = table(win({ used: 800 }), { flowState });
		await chip(wrapper, "Flow").trigger("click");
		expect(wrapper.text()).toContain("No Flow credits used since");
		expect(wrapper.text()).not.toContain(OVER_NOTE);
	});

	it("explains Not itemised in a line under the table, not only on hover", async () => {
		const note = "Not itemised: credits your plan was charged that FAC Cloud's usage records don't break down.";
		const wrapper = table(win({ used: 1440 }));
		expect(wrapper.text()).toContain(note);
		await show(wrapper, "model");
		expect(wrapper.text()).toContain(note);
		await show(wrapper, "conversation");
		expect(wrapper.text()).not.toContain(note);
		await show(wrapper, "spender");
		// A chip hides the row, and its line goes with it.
		await chip(wrapper, "Chat").trigger("click");
		expect(wrapper.text()).not.toContain(note);
		for (const used of [800, 1300]) expect(table(win({ used })).text()).not.toContain(note);
	});

	it("shows what the counter holds when no row accounts for it", () => {
		const wrapper = table(win({ used: 50, spenders: [] }));
		expect(wrapper.text()).toContain("Not itemised");
		expect(total(wrapper)).toContain("50");
		expect(wrapper.text()).not.toContain("No credits used");
	});

	it("says when nothing has been used", () => {
		const wrapper = table(win({ used: 0, spenders: [] }));
		expect(wrapper.text()).toContain("No credits used since Dec 14, 2026");
		expect(wrapper.find('[data-test="total"]').exists()).toBe(false);
	});

	it("totals the previous month from its rows", () => {
		const wrapper = table(win({ used: 1440 }), { previous: true });
		expect(wrapper.text()).not.toContain("Not itemised");
		expect(total(wrapper)).toContain("1,300");
		expect(wrapper.text()).toContain("Previous month");
		expect(wrapper.text()).not.toContain("This cycle");
	});

	it("says when the previous month had no usage", () => {
		const empty = { start: "2026-11-14", end: "2026-12-13", spenders: [] };
		expect(table(empty, { previous: true }).text()).toContain(
			"No credits used between Nov 14, 2026 and Dec 13, 2026",
		);
	});

	it("totals the Model view, with what no row accounts for", async () => {
		const wrapper = table(mixed({ used: 2100 }));
		await show(wrapper, "model");
		expect(names(wrapper)).toEqual(["Claude Haiku 4.5", "Claude Sonnet 5"]);
		expect(rows(wrapper)[0].text()).toContain("1,300");
		expect(wrapper.text()).toContain("Not itemised");
		expect(total(wrapper)).toContain("2,100");
		expect(wrapper.find('[data-test="detail"]').exists()).toBe(false);
	});
});

describe("SpendTable conversations", () => {
	it("lists every conversation with no total and no shares", async () => {
		const wrapper = table(mixed(), { conversations: CONVERSATIONS, hasMore: true });
		await chip(wrapper, "Flow").trigger("click");
		await show(wrapper, "conversation");
		const list = wrapper.getComponent(ConversationList);
		expect(list.props("conversations")).toEqual(CONVERSATIONS);
		expect(list.props("totalCredits")).toBe(0);
		expect(list.props("hasMore")).toBe(true);
		expect(wrapper.find('[data-test="total"]').exists()).toBe(false);
	});

	it("passes on the opening of a conversation and the request for more", async () => {
		const wrapper = table(mixed(), { conversations: CONVERSATIONS, hasMore: true });
		await show(wrapper, "conversation");
		await wrapper.get(".conv-row").trigger("click");
		await wrapper.get(".load-more-btn").trigger("click");
		expect(wrapper.emitted("select-conversation")).toEqual([["s1"]]);
		expect(wrapper.emitted("load-more")).toHaveLength(1);
	});
});

describe("SpendTable selection", () => {
	const asked = (wrapper) => wrapper.emitted("select-person").map(([id]) => id);

	it("asks for the conversations of whoever is selected", async () => {
		const wrapper = table(win({ spenders: [person(), ravi(), flow()], used: 2900 }));
		// Asha spends the most, so she is selected to start with.
		expect(asked(wrapper)).toEqual(["asha@example.com"]);
		await select(wrapper, "Ravi Iyer");
		await select(wrapper, "Frappe Flow");
		await select(wrapper, "Asha Rao");
		expect(asked(wrapper)).toEqual(["asha@example.com", "Ravi@Example.com", null, "asha@example.com"]);
	});

	it("keeps the selection when the view changes under a chip", async () => {
		// Flow leads over everything, Asha leads Chat.
		const spenders = [spender("flow", { flow: 2000 }), person()];
		const wrapper = table(win({ used: 3300, spenders }));
		await chip(wrapper, "Chat").trigger("click");
		await show(wrapper, "model");
		await show(wrapper, "conversation");
		expect(asked(wrapper)).toEqual([null, "asha@example.com"]);
	});

	it("asks again when the window changes, and not when the same one reloads", async () => {
		const wrapper = table(win());
		await wrapper.setProps({ window: win() });
		await wrapper.setProps({ window: win({ start: "2026-11-14", end: "2026-12-13" }) });
		expect(asked(wrapper)).toEqual(["asha@example.com", "asha@example.com"]);
	});
});

describe("SpendTable details", () => {
	const RUNS = [
		{ agent: "frappe_assistant_core/FAC", runs: 214 },
		{ agent: "Follow-ups", runs: 1 },
	];
	const only = (one, props = {}) =>
		table(win({ used: one.credits, spenders: [one] }), props);
	const links = (wrapper) => panel(wrapper).findAll("a").map((a) => [a.text(), a.attributes("href")]);

	it("breaks a person down by what for and by model", () => {
		const wrapper = only(ravi());
		// The row above already names them and gives their total.
		expect(wrapper.find('[data-test="detail-caption"]').exists()).toBe(false);
		const text = panel(wrapper).text();
		expect(text).not.toContain("Ravi Iyer");
		expect(text).toContain("What it was for");
		expect(text).toContain("Chat");
		expect(text).toContain("Choosing a model");
		expect(text).toContain("Memory");
		expect(text).not.toContain("Memory Extraction");
		expect(text).toContain("By model");
		expect(text).toContain("Sonnet 5");
	});

	const caption = (wrapper) => panel(wrapper).get('[data-test="detail-caption"]').text();
	const filteredCaption = async (wrapper) => {
		await chip(wrapper, "Chat").trigger("click");
		return caption(wrapper);
	};

	it("states the whole credits under a chip, where the row shows only part", async () => {
		const wrapper = only(ravi());
		expect(await filteredCaption(wrapper)).toBe("credits this cycle, across all groups");
		expect(rows(wrapper)[0].text()).toContain("500");
		expect(panel(wrapper).get('[data-test="detail-total"]').text()).toBe("700");
	});

	it("says the same of the previous month", async () => {
		const wrapper = only(ravi(), { previous: true });
		expect(await filteredCaption(wrapper)).toBe("credits in the previous month, across all groups");
	});

	it("counts one credit in the singular", async () => {
		const one = only(spender("person", { chat: 1.2 }, { user_id: "a@example.com" }));
		expect(await filteredCaption(one)).toBe("credit this cycle, across all groups");
	});

	it("lists their three costliest conversations and opens one", async () => {
		const wrapper = only(ravi(), { personConversations: CONVERSATIONS });
		const text = panel(wrapper).text();
		expect(text).toContain("Most expensive conversations");
		expect(text).toContain("Conversation 3");
		expect(text).not.toContain("Conversation 4");
		await panel(wrapper).get('[data-test="conversation"]').trigger("click");
		expect(wrapper.emitted("select-conversation")).toEqual([["s1"]]);
	});

	const listView = async (props) => {
		const wrapper = table(mixed(), props);
		await wrapper.findAll("button").find((b) => b.text() === "Conversation").trigger("click");
		return wrapper;
	};
	const kept = [{ conversation_id: "c1", title: "Kept", total_credits: 5 }];

	it("says the list failed, never that the period has no conversations", async () => {
		const wrapper = await listView({ conversationsFailed: true });
		expect(wrapper.text()).toContain("Couldn't load conversations.");
		expect(wrapper.text()).not.toContain("No conversation data");

		await wrapper.get('[data-test="retry-conversations"]').trigger("click");
		expect(wrapper.emitted("retry-conversations")).toHaveLength(1);
	});

	it("keeps the rows already listed beside the failure, with Retry in place of Load more", async () => {
		const wrapper = await listView({ conversations: kept, hasMore: true, conversationsFailed: true });
		expect(wrapper.text()).toContain("Kept");
		expect(wrapper.text()).toContain("Couldn't load conversations.");
		expect(wrapper.text()).not.toContain("Load more conversations");
	});

	it("tells loading, none in the period and a failed load of conversations apart", () => {
		expect(panel(only(ravi())).text()).toContain("Loading conversations...");
		const none = panel(only(ravi(), { personConversations: [] })).text();
		expect(none).toContain("No saved conversations in this period.");
		for (const personConversations of [null, []]) {
			const props = { personConversations, personConversationsFailed: true };
			const failed = panel(only(ravi(), props)).text();
			expect(failed).toContain("Couldn't load conversations.");
			expect(failed).not.toContain("Loading");
			expect(failed).not.toContain("No saved conversations");
		}
	});

	it("offers to raise the limit of a member who has reached it", () => {
		const wrapper = only(ravi(), { membersAtLimitIds: ["ravi@example.com"] });
		expect(panel(wrapper).text()).toContain("At their monthly limit.");
		expect(links(wrapper)).toContainEqual(["Raise it", "/settings/users"]);
	});

	it("says nothing about limits otherwise, or about last month", () => {
		expect(panel(only(ravi())).text()).not.toContain("monthly limit");
		const last = only(ravi(), { previous: true, membersAtLimitIds: ["ravi@example.com"] });
		expect(panel(last).text()).not.toContain("monthly limit");
	});

	it("breaks Flow down by model and by agent runs", () => {
		const wrapper = only(flow(), { flowRuns: RUNS });
		const text = panel(wrapper).text();
		expect(text).toContain("Haiku 4.5");
		expect(text).toContain("Runs by agent (runs, not credits)");
		expect(text).toContain("214 runs");
		expect(text).toContain("1 run");
		expect(text).not.toContain("1 runs");
		expect(text).toContain("FAC");
		expect(text).not.toContain("frappe_assistant_core/");
		expect(text).toContain("FAC Cloud bills Flow to the site, not to an agent or a person.");
		expect(text).not.toContain("What it was for");
		expect(links(wrapper)).toContainEqual(["Open Flow settings", "/connections/flow/setup"]);
	});

	it("writes grouped agents' runs as runs, never as a bare figure like credits", () => {
		const flowRuns = [
			{ agent: "FAC", runs: 214 },
			{ agent: "Migration", runs: 1 },
			{ agent: "Reorder", runs: 1 },
		];
		const wrapper = only(flow(), { flowRuns });
		expect(panel(wrapper).get('[data-test="smaller-total"]').text()).toBe("2 runs");
	});

	it("tells loading, none in the period and a failed load of runs apart", () => {
		const loading = panel(only(flow())).text();
		expect(loading).toContain("Loading runs...");
		expect(loading).not.toContain("No runs");
		const none = panel(only(flow(), { flowRuns: [] })).text();
		expect(none).toContain("No runs on FAC Cloud found for this period.");
		for (const flowRuns of [null, []]) {
			const failed = panel(only(flow(), { flowRuns, flowRunsFailed: true })).text();
			expect(failed).toContain("Couldn't load runs.");
			expect(failed).not.toContain("Loading");
			expect(failed).not.toContain("No runs");
		}
	});

	it("breaks API keys down by model, as their only source says nothing", () => {
		const text = panel(only(keys())).text();
		expect(text).toContain("Haiku 4.5");
		expect(text).toContain("Keys made in FAC Cloud, other than Flow's.");
		expect(text).not.toContain("What it was for");
		expect(text).not.toContain("Flow & API keys");
	});

	it("says what unnamed usage was for", () => {
		const text = panel(only(unassigned())).text();
		expect(text).toContain("What it was for");
		expect(text).toContain("Search indexing");
		expect(text).toContain("Document summaries");
	});
});

describe("SpendTable Flow offer", () => {
	const offered = (flowState) => table(win(), { flowState }).find('[data-test="flow-offer"]');

	it("offers to connect a Flow that is not using FAC Cloud", () => {
		const offer = offered({ flow: true, using_fac_cloud: false });
		expect(offer.text()).toContain("Flow isn't using FAC Cloud.");
		expect(offer.get("a").attributes("href")).toBe("/connections/flow/setup");
		expect(offer.get("a").text()).toBe("Connect it");
	});

	it("stays quiet when Flow is connected, absent or not yet known", () => {
		expect(offered({ flow: true, using_fac_cloud: true }).exists()).toBe(false);
		expect(offered({ flow: false }).exists()).toBe(false);
		expect(offered(null).exists()).toBe(false);
	});
});

describe("SpendTable details under the row", () => {
	const desktop = window.innerWidth;
	afterEach(() => (window.innerWidth = desktop));

	const headings = (wrapper) => wrapper.findAll("thead th").map((th) => th.text());

	it("opens the details under the selected row on a wide screen, across every column", async () => {
		const wrapper = table(mixed());
		await flushPromises();
		expect(headings(wrapper)).toEqual(["Spender", "This cycle", "Share", "Credits"]);
		expect(wrapper.find('[data-test="side"]').exists()).toBe(false);
		await select(wrapper, "Ravi Iyer");
		const order = wrapper.findAll("tbody tr");
		const chosen = order.findIndex((tr) => tr.text().startsWith("Ravi Iyer"));
		expect(order[chosen + 1].attributes("data-test")).toBe("detail-row");
		expect(order[chosen + 1].get("td").attributes("colspan")).toBe("4");
		expect(wrapper.findAll('[data-test="detail"]')).toHaveLength(1);
		expect(order[chosen + 1].findAll(".detail-columns > .detail-section h3").map((h) => h.text())).toEqual([
			"What it was for",
			"By model",
			"Most expensive conversations",
		]);
	});

	it("does the same on a phone, without the two wide columns", async () => {
		window.innerWidth = 390;
		const wrapper = table(mixed());
		await flushPromises();
		expect(headings(wrapper)).toEqual(["Spender", "Credits"]);
		await select(wrapper, "Ravi Iyer");
		const order = wrapper.findAll("tbody tr");
		const chosen = order.findIndex((tr) => tr.text().startsWith("Ravi Iyer"));
		expect(order[chosen + 1].attributes("data-test")).toBe("detail-row");
		expect(order[chosen + 1].get("td").attributes("colspan")).toBe("2");
		expect(order[chosen + 1].text()).toContain("What it was for");
		expect(wrapper.findAll('[data-test="detail"]')).toHaveLength(1);
	});
});

describe("SpendTable row choice", () => {
	it("keeps the chosen row in its place when the details above it close", async () => {
		const wrapper = table(mixed());
		await flushPromises();
		const chosen = rows(wrapper).find((row) => row.text().includes("API keys"));
		// jsdom lays nothing out: these stand for the browser's answers before and after the change.
		const scroller = wrapper.element.parentElement ?? wrapper.element;
		scroller.style.overflowY = "auto";
		scroller.scrollBy = vi.fn();
		const tops = [400, 150];
		chosen.element.getBoundingClientRect = () => ({ top: tops.shift() ?? 150 });
		await chosen.trigger("click");
		await flushPromises();
		expect(scroller.scrollBy).toHaveBeenCalledWith(0, -250);
	});
});

describe("SpendTable people who share a name", () => {
	const sam = (user_id, group, credits) =>
		spender("person", { [group]: credits }, { user_id, full_name: "Sam Roy" });
	const emails = (wrapper) => wrapper.findAll('[data-test="row-email"]').map((el) => el.text());
	const twins = () =>
		win({ used: 2000, spenders: [sam("sam@example.com", "chat", 800), sam("s.roy@example.com", "background", 400), ravi(), flow()] });

	it("shows each one's email under the name, and nobody else's", () => {
		expect(emails(table(twins()))).toEqual(["sam@example.com", "s.roy@example.com"]);
	});

	it("still does when a chip leaves only one of them", async () => {
		const wrapper = table(twins());
		await chip(wrapper, "Background").trigger("click");
		expect(emails(wrapper)).toEqual(["s.roy@example.com"]);
	});
});

describe("Sparkline", () => {
	const points = (values) =>
		mount(Sparkline, { props: { values, token: "--ql-chart-chat" } })
			.get("polyline")
			.attributes("points");

	it("draws a line on the first day of a cycle and over days with nothing", () => {
		for (const values of [[5], [0, 0, 0], []]) {
			expect(points(values)).not.toContain("NaN");
			expect(points(values).split(" ").length).toBeGreaterThanOrEqual(2);
		}
	});
});
