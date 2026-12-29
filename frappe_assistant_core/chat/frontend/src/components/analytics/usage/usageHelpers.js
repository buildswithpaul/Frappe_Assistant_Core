import { formatResetDate, nextResetDate } from "@/components/spotlight/spotlightRules";
import { percentUsed } from "@/utils/creditPercent";
import { __ } from "@/utils/i18n";
import { personalLimitBlock } from "@/utils/personalLimit";

/**
 * This month's allowance as the billing cycle reports it, ready for AllowanceCard.
 * A fallback snapshot (the figures could not be loaded) reports a total of -1, so it is
 * flagged `unknown` rather than being read as an unlimited plan.
 */
export function monthAllowance(quota) {
	const unknown = Boolean(quota.is_fallback);
	const reset = unknown ? null : nextResetDate(quota);
	return {
		used: quota.quota_used,
		total: quota.quota_total,
		percent: percentUsed(quota),
		unlimited: !unknown && Boolean(quota.is_unlimited || quota.quota_total === -1),
		unknown,
		resetDate: reset ? formatResetDate(reset) : null,
	};
}

/** How many of a member's costliest conversations their details list. */
export const TOP_CONVERSATIONS = 3;

/** Members who have used their whole personal monthly limit (rows from users.list). */
const membersWithNoneLeft = (users) => (users || []).filter((u) => personalLimitBlock(u));

export function countMembersAtLimit(users) {
	return membersWithNoneLeft(users).length;
}

export function memberIdsAtLimit(users) {
	return membersWithNoneLeft(users)
		.map((u) => u.user_id)
		.filter(Boolean);
}

/**
 * What the band shows for "members at their limit" from one page of members. AR caps a page at
 * 100, so a page with more behind it only gives a lower bound: "3+", or nothing to show at all.
 */
export function membersAtLimitLabel(result) {
	const count = countMembersAtLimit(result?.users);
	if (!result?.pagination?.has_more) return count;
	return count > 0 ? `${count}+` : null;
}

/** Whole credits in the browser locale, the same way the rest of the Usage page prints numbers. */
export function formatCredits(value) {
	return Math.round(Number(value) || 0).toLocaleString();
}

/** `{name: credits}` as labelled rows for BreakdownBars, biggest first. */
export function creditRows(totals, label) {
	return Object.entries(totals)
		.map(([key, value]) => ({ key, value, label: label(key), text: formatCredits(value) }))
		.sort((a, b) => b.value - a.value);
}

/** Says a `breakdown` window had no spending, with its dates; `group` is a chip's label. */
export function noCreditsText(window, { previous = false, group = null } = {}) {
	const start = formatResetDate(window.start);
	if (!previous) {
		return group
			? __("No {0} credits used since {1}", [group, start])
			: __("No credits used since {0}", [start]);
	}
	const end = formatResetDate(window.end);
	return group
		? __("No {0} credits used between {1} and {2}", [group, start, end])
		: __("No credits used between {0} and {1}", [start, end]);
}

/** The ids of people who share a name with another, so that a list can tell them apart. */
export function namesakeIds(spenders) {
	const idsByName = new Map();
	for (const { kind, full_name, user_id } of spenders) {
		const name = kind === "person" && full_name?.trim().toLowerCase();
		if (name) idsByName.set(name, [...(idsByName.get(name) ?? []), user_id]);
	}
	return new Set([...idsByName.values()].filter((ids) => ids.length > 1).flat());
}
