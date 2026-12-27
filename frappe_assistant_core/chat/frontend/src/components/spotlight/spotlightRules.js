/**
 * Which Spotlight to show, and what it says. Pure: no Vue, no network.
 * The Desk widget's panel shares this module (surface "widget"), so there is one copy of the rules.
 */

import { percentUsed } from "@/utils/creditPercent";

export const DAILY_KEY = (user, surface) => `fac_spotlight_last_shown:${user}:${surface}`;
export const QUOTA_KEY = (user, cycle, threshold) => `fac_quota_moment:${user}:${cycle}:${threshold}`;
export const PLANS_ROUTE = "/settings/billing?tab=plans";
export const CREDITS_ROUTE = "/settings/billing?tab=credits";
export const USAGE_BUY_ROUTE = "/analytics?buy=1";
export const USERS_ROUTE = "/settings/users";

const pad = (n) => String(n).padStart(2, "0");

export function localDate(now = new Date()) {
	return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function cycleStart(status, now = new Date()) {
	const raw = status?.billing_cycle_start;
	if (raw) return String(raw).slice(0, 10);
	return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-01`;
}

/**
 * The first cycle date strictly after today, month by month from `billing_cycle_start` (clamping
 * to short months). The search starts at this month: AR only moves the start when the cycle rolls,
 * so it can be months stale, and a scheduled downgrade stamps it months ahead.
 */
export function nextResetDate(status, now = new Date()) {
	const raw = status?.billing_cycle_start;
	if (!raw) return null;
	const [y, m, d] = String(raw).slice(0, 10).split("-").map(Number);
	const today = localDate(now);
	const thisMonth = (now.getFullYear() - y) * 12 + now.getMonth() - (m - 1);
	for (let step = thisMonth; ; step++) {
		const last = new Date(y, m - 1 + step + 1, 0).getDate();
		const candidate = localDate(new Date(y, m - 1 + step, Math.min(d, last)));
		if (candidate > today) return candidate;
	}
}

export function formatResetDate(iso) {
	const [y, m, d] = iso.split("-").map(Number);
	return new Date(y, m - 1, d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export function quotaThreshold(status) {
	if (!status || status.is_unlimited || status.is_fallback) return 0;
	if (status.credits_exhausted === true) return 100;
	if (!status.in_overage && percentUsed(status) >= 80) return 80;
	return 0;
}

export function pickAnnouncement(notifications) {
	return (notifications || []).find((n) => n.display_style === "modal" && !n.dismissed) || null;
}

const fmt = (n) => Math.max(0, Math.round(Number(n) || 0)).toLocaleString();

/**
 * The quota Spotlight. `personalLimit` (`{used, limit}` from personalLimitBlock) is set when the
 * user has also reached their own monthly limit: AR checks that first, so buying credits would not
 * let them chat, and the limit leads the explanation. `flowOnFacCloud` names Flow among what is
 * paused, as Flow's models then spend the same credits.
 */
export function quotaContent(status, personalLimit = null, { flowOnFacCloud = false } = {}) {
	const threshold = quotaThreshold(status);
	const hasUpgradeKey = Object.prototype.hasOwnProperty.call(status || {}, "upgrade");
	const upgrade = hasUpgradeKey ? status.upgrade : undefined;
	const reset = nextResetDate(status);
	const resetLine = reset ? ` Credits reset on ${formatResetDate(reset)}.` : "";

	const title = threshold === 100
		? "You've used all of this month's credits"
		: `You've used ${percentUsed(status)}% of this month's credits`;
	const body = threshold === 100
		? `${flowOnFacCloud ? "Flow and FAC Chat are" : "FAC Chat is"} paused for your workspace.${resetLine} ` +
			"Upgrade or buy credits to keep going now."
		: `${fmt(status?.quota_remaining)} credits left on ${status?.plan || "your plan"}.${resetLine}`;

	const topPlan = hasUpgradeKey && upgrade === null;
	if (personalLimit && threshold === 100) {
		return {
			kind: "quota",
			id: "quota-100-limit",
			threshold,
			eyebrow: "Your personal limit",
			title: "Your personal limit is reached, and so are the team's credits",
			body:
				`You've used ${fmt(personalLimit.used)} of your ${fmt(personalLimit.limit)} monthly credits. ` +
				"Buying credits won't raise a personal limit, so change it in Settings → Users first " +
				`(0 means no personal limit). The workspace is paused too.${resetLine} ` +
				"Upgrade or buy credits to keep the team going." +
				(personalLimit.stale ? " (May be out of date)" : ""),
			highlights: [],
			media: { art: "quota" },
			primary: { label: "Change limit", route: USERS_ROUTE },
			secondary: { label: "Buy credits", route: USAGE_BUY_ROUTE },
		};
	}
	return {
		kind: "quota",
		id: `quota-${threshold}`,
		threshold,
		eyebrow: upgrade?.plan ? `With ${upgrade.plan} you get` : "Credits",
		title,
		body,
		highlights: Array.isArray(upgrade?.benefits) ? [...upgrade.benefits] : [],
		media: { art: "quota" },
		primary: topPlan
			? { label: "Buy credits", route: USAGE_BUY_ROUTE }
			: { label: "See plans", route: PLANS_ROUTE },
		secondary: topPlan ? null : { label: "Buy credits", route: USAGE_BUY_ROUTE },
	};
}

export function announcementContent(n) {
	const label = n.action_label && String(n.action_label).trim() ? n.action_label : "Got it";
	const primary = { label };

	// Validate route: must start with / (not // or /\) and have no whitespace
	if (n.action_route && /^\/(?![/\\])/.test(n.action_route) && !/\s/.test(n.action_route)) {
		primary.route = n.action_route;
	} else if (n.action_url) {
		// Validate URL: must parse and have http/https protocol
		try {
			const url = new URL(n.action_url);
			if (url.protocol === "http:" || url.protocol === "https:") {
				primary.url = n.action_url;
			}
		} catch {
			// Invalid URL or not a URL, skip
		}
	}

	return {
		kind: "announcement",
		id: n.id,
		eyebrow: n.eyebrow || "",
		title: n.title,
		body: n.message || "",
		highlights: Array.isArray(n.highlights) ? n.highlights : [],
		media: n.media_url ? { url: n.media_url, type: n.media_type || "image", alt: n.media_alt || "" } : null,
		primary,
		secondary: { label: "Not now" },
	};
}

export const storage = {
	get(key) {
		try {
			return window.localStorage.getItem(key);
		} catch {
			return null;
		}
	},
	set(key, value) {
		try {
			window.localStorage.setItem(key, value);
		} catch {
			// Storage disabled: the cap and once-per-cycle rules hold for this page load only.
		}
	},
};
