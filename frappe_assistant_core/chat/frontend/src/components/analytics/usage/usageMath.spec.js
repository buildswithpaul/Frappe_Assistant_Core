import { describe, it, expect } from "vitest";
import {
	GROUPS,
	creditsLeft,
	cycleDates,
	dailySeries,
	forecast,
	groupTotals,
	modelRows,
	reconcile,
	spenderRows,
	totalsBy,
} from "./usageMath";
import { NOW, person, win } from "./usageFixtures";

describe("forecast", () => {
	it("forecasts from the last seven days of recorded usage", () => {
		expect(forecast(win(), NOW)).toEqual({ projected: 3200, perDay: 100, daysToOut: null });
		expect(forecast(win({ quota: 2000 }), NOW).daysToOut).toBe(6);
	});

	it("is not slowed by a counter restarted mid-cycle", () => {
		expect(forecast(win({ used: 300 }), NOW).projected).toBe(2100);
	});

	it("paces on complete days only", () => {
		// A window ends today, so today's part-day usage is in `daily`.
		const one = person();
		one.daily["2026-12-27"] = { chat: 9000 };
		expect(forecast(win({ spenders: [one] }), NOW).perDay).toBe(100);
	});

	it("has no forecast when unlimited, without a counter, over plan, early or overdue", () => {
		for (const w of [
			win({ quota: -1 }),
			win({ quota: undefined, used: undefined }),
			win({ used: 6000 }),
			win({ start: "2026-12-25" }),
			win({ start: "2026-10-14" }),
		])
			expect(forecast(w, NOW)).toBeNull();
	});
});

describe("creditsLeft", () => {
	it("is what the plan still holds, and nothing without a limit or once it is used up", () => {
		expect(creditsLeft(win({ used: 1400 }), 5000)).toBe(3600);
		expect(creditsLeft(win({ used: 5000 }), 5000)).toBeNull();
		expect(creditsLeft(win(), null)).toBeNull();
	});
});

describe("cycleDates", () => {
	it("counts complete days gone and the days up to the reset", () => {
		expect(cycleDates(win(), NOW)).toEqual({
			reset: "2027-01-14",
			daysElapsed: 13,
			daysLeft: 18,
			overdue: false,
		});
	});

	it("is overdue from a calendar month after the start, short months included", () => {
		// AR ends the cycle window on its own today, so `end` moves with the date.
		expect(cycleDates(win({ end: "2027-01-13" }), new Date(2027, 0, 13)).overdue).toBe(false);
		expect(cycleDates(win({ end: "2027-01-14" }), new Date(2027, 0, 14)).overdue).toBe(true);
		const january = win({ start: "2027-01-31", end: "2027-02-28" });
		expect(cycleDates(january, new Date(2027, 1, 28)).overdue).toBe(true);
	});

	it("counts from FAC Cloud's today when the browser is a day ahead", () => {
		// A browser east of the site is on the next date while FAC Cloud is still on `end`.
		const dayAhead = new Date(2026, 11, 28, 12);
		expect(cycleDates(win(), dayAhead)).toEqual(cycleDates(win(), NOW));
		expect(forecast(win(), dayAhead)).toEqual(forecast(win(), NOW));
	});

	it("does not roll to the next cycle before FAC Cloud reaches the reset", () => {
		const eve = win({ end: "2027-01-13" });
		expect(cycleDates(eve, new Date(2027, 0, 14))).toEqual({
			reset: "2027-01-14",
			daysElapsed: 30,
			daysLeft: 1,
			overdue: false,
		});
	});

	it("counts from the browser's date when the window has no end", () => {
		// FAC copies `end` into a member's window by name, so it is null if FAC Cloud sends none.
		expect(cycleDates(win({ end: null }), NOW)).toEqual(cycleDates(win(), NOW));
	});
});

describe("reconcile", () => {
	it("reconciles the counter with the rows", () => {
		// The rows record 1300.
		expect(reconcile(win({ used: 1440 }))).toMatchObject({ kind: "gap", gap: 140, total: 1440 });
		expect(reconcile(win({ used: 800 }))).toMatchObject({ kind: "over", total: 1300 });
		expect(reconcile(win({ used: 1300.4 })).kind).toBe("even");
		expect(reconcile(win({ used: undefined }))).toMatchObject({ kind: "none", total: 1300 });
	});

	it("totals the counter when it differs from the rows by less than a credit", () => {
		// So the table's total and the figure above it round to the same number.
		expect(reconcile(win({ used: 1300.6 }))).toMatchObject({ kind: "even", total: 1300.6 });
	});
});

describe("rows and totals", () => {
	it("survives a tenant with no usage", () => {
		expect(groupTotals([]).total).toBe(0);
		expect(modelRows([])).toEqual([]);
		expect(forecast(win({ spenders: [], used: 0 }), NOW).projected).toBe(0);
	});

	it("totals each group, in bar order", () => {
		const flow = person({ kind: "flow", user_id: null, groups: { flow: 40 } });
		expect(groupTotals([person(), flow])).toEqual({
			chat: 1300,
			flow: 40,
			keys: 0,
			workflows: 0,
			background: 0,
			total: 1340,
		});
		expect(GROUPS).toEqual(["chat", "flow", "keys", "workflows", "background"]);
	});

	it("filters rows and daily series by group", () => {
		const one = person({
			groups: { chat: 5, background: 2 },
			daily: { "2026-12-14": { chat: 5 }, "2026-12-15": { background: 2 } },
		});
		const [row] = spenderRows([one], "background");
		expect([row.credits, row.parts]).toEqual([2, { background: 2 }]);
		expect(dailySeries(one, win({ end: "2026-12-15" }), "background")).toEqual([0, 2]);
	});

	it("lists the biggest spender first and drops those with nothing under the filter", () => {
		const flow = person({ kind: "flow", user_id: null, groups: { flow: 2000 } });
		const rows = spenderRows([person(), flow], null);
		expect(rows.map((row) => [row.key, row.credits])).toEqual([
			["flow", 2000],
			["asha@example.com", 1300],
		]);
		expect(spenderRows([person(), flow], "flow").map((row) => row.key)).toEqual(["flow"]);
	});

	it("adds up each model across spenders, highest first", () => {
		const spenders = [person({ models: { small: 5, large: 20 } }), person({ models: { small: 30 } })];
		expect(modelRows(spenders)).toEqual([
			{ model: "small", credits: 35 },
			{ model: "large", credits: 20 },
		]);
	});

	it("totals a spender field by name across spenders", () => {
		const spenders = [person({ sources: { Chat: 5 } }), person({ sources: { Chat: 2, Embedding: 1 } })];
		expect(totalsBy(spenders, "sources")).toEqual({ Chat: 7, Embedding: 1 });
		expect(totalsBy([], "sources")).toEqual({});
	});
});
