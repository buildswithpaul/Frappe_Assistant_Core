/**
 * The usage page's arithmetic over a `breakdown` window from FAC Cloud. Pure: no Vue, no network.
 * A window is `{start, end, spenders, used?, quota?}`, its dates `YYYY-MM-DD`.
 */

import { localDate, nextResetDate } from "@/components/spotlight/spotlightRules";
import { __ } from "@/utils/i18n";

export const GROUP_META = {
	chat: { label: () => __("Chat"), token: "--ql-chart-chat" },
	flow: { label: () => __("Flow"), token: "--ql-chart-flow" },
	keys: { label: () => __("API keys"), token: "--ql-chart-keys" },
	workflows: { label: () => __("Workflows"), token: "--ql-chart-workflows" },
	background: { label: () => __("Background"), token: "--ql-chart-background" },
};
/** In bar order. */
export const GROUPS = Object.keys(GROUP_META);

const DAY_MS = 24 * 60 * 60 * 1000;
const PACE_DAYS = 7;
const MIN_FORECAST_DAYS = 3;

/** Local midnight: `new Date("YYYY-MM-DD")` is UTC, so a day early west of it. */
const toDate = (iso) => {
	const [y, m, d] = iso.split("-").map(Number);
	return new Date(y, m - 1, d);
};
const addDays = (date, days) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
// Rounded, because a day with a clock change is not 24 hours.
const daysBetween = (from, to) => Math.round((to - from) / DAY_MS);

const sum = (values) => values.reduce((total, value) => total + value, 0);
/** The given groups that have credits in `totals`. */
const pickGroups = (totals, groups) =>
	Object.fromEntries(groups.filter((group) => totals[group]).map((group) => [group, totals[group]]));
const groupsFor = (filter) => (filter ? [filter] : GROUPS);
const byCredits = (a, b) => b.credits - a.credits;

export function groupTotals(spenders) {
	const totals = Object.fromEntries(
		GROUPS.map((group) => [group, sum(spenders.map((spender) => spender.groups[group] || 0))]),
	);
	return { ...totals, total: sum(Object.values(totals)) };
}

/**
 * FAC Cloud's today, which ends the cycle window and dates the usage rows; a browser in another time
 * zone can be a day either side. `now` covers a window sent without an `end`.
 */
const cycleToday = (window, now) => toDate(window.end || localDate(now));

/** For the current cycle's window. `daysElapsed` counts complete days, so today is in `daysLeft`. */
export function cycleDates(window, now) {
	const cycle = { billing_cycle_start: window.start };
	const start = toDate(window.start);
	const today = cycleToday(window, now);
	const reset = nextResetDate(cycle, today);
	return {
		reset,
		daysElapsed: Math.max(0, daysBetween(start, today)),
		daysLeft: daysBetween(today, toDate(reset)),
		// An unpaid cycle does not roll. Asked as of the start, the next reset is a month after it.
		overdue: localDate(today) >= nextResetDate(cycle, start),
	};
}

/** Recorded credits a day over the `days` complete days before `today`. */
function recentPace(spenders, days, today) {
	const recent = Array.from({ length: days }, (_, i) => localDate(addDays(today, -(i + 1))));
	const credits = spenders.flatMap((spender) =>
		recent.flatMap((day) => Object.values(spender.daily[day] || {})),
	);
	return sum(credits) / days;
}

/**
 * Where this cycle ends at the recent pace, or null when there is nothing honest to say. The pace
 * comes from the rows, not the counter, which can restart after the cycle's start date.
 */
export function forecast(window, now) {
	const { used, quota } = window;
	// Also rules out an unlimited plan (quota -1) and a window with no counter.
	if (!(quota > 0 && used < quota)) return null;
	const { daysElapsed, daysLeft, overdue } = cycleDates(window, now);
	if (overdue || daysElapsed < MIN_FORECAST_DAYS) return null;
	const days = Math.min(PACE_DAYS, daysElapsed);
	const perDay = recentPace(window.spenders, days, cycleToday(window, now));
	const projected = used + perDay * daysLeft;
	const daysToOut = projected > quota ? Math.ceil((quota - used) / perDay) : null;
	return { projected, perDay, daysToOut };
}

/**
 * How the plan's counter compares with the recorded rows: `gap` is credits no row accounts for,
 * `over` is rows the counter does not include. `total` is what the spend table adds up to: the
 * counter, or the rows when they exceed it or there is no counter.
 */
export function reconcile(window) {
	const recorded = groupTotals(window.spenders).total;
	if (window.used === undefined) return { kind: "none", gap: 0, total: recorded, recorded };
	const gap = window.used - recorded;
	const kind = gap >= 1 ? "gap" : gap <= -1 ? "over" : "even";
	return { kind, gap, total: kind === "over" ? recorded : window.used, recorded };
}

/** What the period used: the plan's counter, or the rows' total when there is no counter. */
export const headlineCredits = (window) => window.used ?? groupTotals(window.spenders).total;

/** The plan credits still unused; null without a plan limit, and once it is used up. */
export function creditsLeft(window, limit) {
	const used = headlineCredits(window);
	return limit !== null && used < limit ? limit - used : null;
}

/**
 * The plan bar's parts in legend order: each group with credits (Flow also when connected), then
 * the credits no row accounts for. `share` is of what the spend table totals; `width` is of the bar,
 * which ends at the plan's `limit` or else at what was used. So when the rows exceed the counter,
 * their proportions are drawn across the counter's length.
 */
export function meterParts(window, { limit = null, flowConnected = false } = {}) {
	const { kind, gap, total } = reconcile(window);
	const totals = groupTotals(window.spenders);
	const used = headlineCredits(window);
	const scale = Math.max(limit ?? 0, used);
	const shown = GROUPS.filter((group) => totals[group] > 0 || (group === "flow" && flowConnected));
	const parts = shown.map((group) => ({
		key: group,
		label: GROUP_META[group].label(),
		token: GROUP_META[group].token,
		credits: totals[group],
	}));
	if (kind === "gap") parts.push({ key: "gap", label: __("Not itemised"), credits: gap });
	return parts.map((part) => {
		const share = total ? part.credits / total : 0;
		return { ...part, share, width: scale ? (share * used) / scale : 0 };
	});
}

/** One row per spender with credits under `filter` (a group, or null for all), biggest first. */
export function spenderRows(spenders, filter) {
	return spenders
		.map((spender) => {
			const parts = pickGroups(spender.groups, groupsFor(filter));
			// Only people carry a user_id; the other kinds are one merged spender each.
			const key = spender.user_id ?? spender.kind;
			return { key, spender, credits: sum(Object.values(parts)), parts };
		})
		.filter((row) => row.credits > 0)
		.sort(byCredits);
}

/** `{name: credits}` summed over the spenders' `field`, "models" or "sources". */
export function totalsBy(spenders, field) {
	const totals = {};
	for (const spender of spenders) {
		for (const [name, credits] of Object.entries(spender[field])) {
			totals[name] = (totals[name] || 0) + credits;
		}
	}
	return totals;
}

export function modelRows(spenders) {
	return Object.entries(totalsBy(spenders, "models"))
		.map(([model, credits]) => ({ model, credits }))
		.sort(byCredits);
}

/** A spender's credits for each day of the window, for its sparkline. */
export function dailySeries(spender, window, filter) {
	const start = toDate(window.start);
	const length = daysBetween(start, toDate(window.end)) + 1;
	return Array.from({ length }, (_, i) => {
		const day = spender.daily[localDate(addDays(start, i))] || {};
		return sum(Object.values(pickGroups(day, groupsFor(filter))));
	});
}
