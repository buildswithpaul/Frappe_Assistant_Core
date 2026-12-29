import { afterEach, describe, it, expect, vi } from "vitest";
import { countMembersAtLimit, membersAtLimitLabel, monthAllowance, namesakeIds } from "./usageHelpers";

describe("monthAllowance", () => {
	afterEach(() => vi.useRealTimers());

	it("reads the billing cycle, not a window sum", () => {
		// The reset date is the next cycle start after today: fix today, or the test fails once Nov 5 has passed
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(new Date(2026, 9, 20));
		expect(
			monthAllowance({ quota_used: 2500, quota_total: 10000, percentage_used: 25, billing_cycle_start: "2026-10-05" }),
		).toEqual({ used: 2500, total: 10000, percent: 25, unlimited: false, unknown: false, resetDate: "Nov 5, 2026" });
	});

	// BillingHero and both credit bands print this date. A scheduled downgrade stamps the start ahead.
	it("gives the next reset for a cycle start stamped ahead", () => {
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(new Date(2026, 11, 27));
		expect(monthAllowance({ quota_total: 100, billing_cycle_start: "2027-01-10" }).resetDate).toBe(
			"Jan 10, 2027",
		);
	});

	it("flags an unlimited plan from a total of -1", () => {
		expect(monthAllowance({ quota_used: 5, quota_total: -1, percentage_used: 0 }).unlimited).toBe(true);
	});

	it("treats a missing percentage as 0, never NaN", () => {
		expect(monthAllowance({ quota_used: 0, quota_total: 100 }).percent).toBe(0);
	});

	it("caps the percentage at 100", () => {
		expect(monthAllowance({ quota_used: 12000, quota_total: 10000, percentage_used: 120 }).percent).toBe(100);
	});

	it("rounds down and keeps 99 until the allowance is spent", () => {
		expect(monthAllowance({ quota_used: 8760, quota_total: 10000 }).percent).toBe(87);
		expect(monthAllowance({ quota_used: 9960, quota_total: 10000 }).percent).toBe(99);
	});

	it("marks the fallback snapshot unknown, never unlimited", () => {
		const fallback = { plan: "Unknown", quota_used: 0, quota_total: -1, is_fallback: true, billing_cycle_start: "2026-10-05" };
		const result = monthAllowance(fallback);
		expect(result.unknown).toBe(true);
		expect(result.unlimited).toBe(false);
		expect(result.resetDate).toBeNull();
	});
});

describe("countMembersAtLimit", () => {
	it("counts only members who hit a personal limit", () => {
		expect(
			countMembersAtLimit([
				{ monthly_credit_limit: 100, credits_used_this_month: 100 },
				{ monthly_credit_limit: 0, credits_used_this_month: 999 },
				{ monthly_credit_limit: 100, credits_used_this_month: 10 },
			]),
		).toBe(1);
	});
});

describe("membersAtLimitLabel", () => {
	const atLimit = { monthly_credit_limit: 5, credits_used_this_month: 5 };
	it("is the plain count when the page is complete", () => {
		expect(membersAtLimitLabel({ users: [atLimit, atLimit], pagination: { has_more: false } })).toBe(2);
		expect(membersAtLimitLabel({ users: [], pagination: { has_more: false } })).toBe(0);
	});
	it("is a lower bound when more members exist than the page holds", () => {
		expect(membersAtLimitLabel({ users: [atLimit, atLimit, atLimit], pagination: { has_more: true } })).toBe("3+");
	});
	it("is hidden when the page has more behind it and none are at their limit", () => {
		expect(membersAtLimitLabel({ users: [{ monthly_credit_limit: 0 }], pagination: { has_more: true } })).toBeNull();
	});
});

describe("namesakeIds", () => {
	const member = (full_name, user_id, kind = "person") => ({ kind, full_name, user_id });

	it("finds people who share a name, however it is typed", () => {
		const spenders = [
			member("Sam Roy", "sam@example.com"),
			member(" sam roy", "s.roy@example.com"),
			member("Asha Rao", "asha@example.com"),
		];
		expect([...namesakeIds(spenders)]).toEqual(["sam@example.com", "s.roy@example.com"]);
	});

	it("counts only people with a name", () => {
		const spenders = [
			member("Sam Roy", "sam@example.com"),
			member("Sam Roy", null, "flow"),
			member(undefined, "a@example.com"),
			member("", "b@example.com"),
		];
		expect(namesakeIds(spenders).size).toBe(0);
	});
});
