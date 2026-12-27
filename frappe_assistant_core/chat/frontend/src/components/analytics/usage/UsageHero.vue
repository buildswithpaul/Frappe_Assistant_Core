<template>
	<section class="usage-hero">
		<p v-if="banner" class="hero-banner" role="status" data-test="banner">
			<span>{{ banner[0] }}</span> <span v-if="banner[1]">{{ banner[1] }}</span>
		</p>
		<div class="hero-columns">
			<div class="hero-card">
				<p class="hero-period">{{ periodText }}</p>
				<p class="hero-headline">
					{{ headline[0] }}<span class="hero-figure">{{ formatCredits(used) }}</span
					><span class="hero-caption">{{ headline[1] }}</span>
				</p>
				<PlanMeter :window="counted" :limit="limit" :flow-connected="flowConnected" />
				<p v-if="pace" class="hero-forecast">
					{{ paceText[0] }}<b>{{ formatCredits(pace.projected) }}</b>{{ paceText[1] }}
				</p>
			</div>
			<div class="hero-side">
				<ExtraCreditsCard :balance="creditBalance" @buy-credits="emit('buy-credits')" />
				<MemberLimitsCard :members-at-limit="membersAtLimit" />
			</div>
		</div>
	</section>
</template>

<script setup>
import { computed } from "vue";
import { formatResetDate } from "@/components/spotlight/spotlightRules";
import { __, MARK, splitAround } from "@/utils/i18n";
import ExtraCreditsCard from "./ExtraCreditsCard.vue";
import MemberLimitsCard from "./MemberLimitsCard.vue";
import PlanMeter from "./PlanMeter.vue";
import { formatCredits } from "./usageHelpers";
import { cycleDates, forecast, headlineCredits } from "./usageMath";

const props = defineProps({
	window: { type: Object, required: true },
	// Last month's window: its dates and total only.
	previous: { type: Boolean, default: false },
	flowConnected: { type: Boolean, default: false },
	// Null when unknown, which is not the same as none.
	creditBalance: { type: Number, default: null },
	membersAtLimit: { type: [Number, String], default: null },
});

const emit = defineEmits(["buy-credits"]);

// Last month has no counter: its total is its rows'.
const counted = computed(() => (props.previous ? { spenders: props.window.spenders } : props.window));
const used = computed(() => headlineCredits(counted.value));
// A plan of 0 credits is not "no limit" (that is -1, or no quota): only extra credits can be spent.
const noPlanCredits = computed(() => counted.value.quota === 0);
// An unlimited plan reports -1.
const limit = computed(() => {
	const { used, quota } = counted.value;
	return used !== undefined && quota > 0 ? quota : null;
});
const dates = computed(() => (props.previous ? null : cycleDates(props.window, new Date())));
const pace = computed(() => (props.previous ? null : forecast(props.window, new Date())));

const periodText = computed(() => {
	const start = formatResetDate(props.window.start);
	if (!dates.value) return __("{0} to {1}", [start, formatResetDate(props.window.end)]);
	const { reset, daysLeft, overdue } = dates.value;
	if (overdue) return __("Since {0}", [start]);
	const end = formatResetDate(reset);
	return daysLeft === 1
		? __("{0} to {1}, 1 day left", [start, end])
		: __("{0} to {1}, {2} days left", [start, end, daysLeft]);
});

/** The words either side of the big figure. */
const headline = computed(() => {
	if (limit.value !== null) {
		return splitAround(__("{0} of {1} plan credits used", [MARK, formatCredits(limit.value)]));
	}
	if (!props.previous && props.window.quota === -1) {
		return splitAround(__("{0} credits used, unlimited plan", [MARK]));
	}
	return splitAround(__("{0} credits used", [MARK]));
});

const paceText = computed(() =>
	splitAround(
		__("On pace for about {0} by {1}, at {2} a day.", [
			MARK,
			formatResetDate(dates.value.reset),
			formatCredits(pace.value.perDay),
		]),
	),
);

/** What happens once the plan credits are gone, as far as the balance is known. */
function usedUpNext(balance) {
	if (balance >= 1) {
		if (Math.round(balance) === 1) {
			return props.flowConnected
				? __("Chat and Flow are running on your 1 extra credit.")
				: __("Chat is running on your 1 extra credit.");
		}
		const extra = formatCredits(balance);
		return props.flowConnected
			? __("Chat and Flow are running on your {0} extra credits.", [extra])
			: __("Chat is running on your {0} extra credits.", [extra]);
	}
	return balance === null ? "" : __("Add credits to carry on.");
}

/** The same before they are gone. `shortfall` is what the pace needs beyond the plan this cycle. */
function runningOutNext(balance, shortfall) {
	if (balance === null) return "";
	if (balance < 1) {
		const reset = formatResetDate(dates.value.reset);
		return props.flowConnected
			? __("Chat and Flow stop until {0} unless you add credits.", [reset])
			: __("Chat stops until {0} unless you add credits.", [reset]);
	}
	const extra = formatCredits(balance);
	const single = Math.round(balance) === 1;
	if (balance >= shortfall) {
		return single
			? __("Your 1 extra credit is used after that.")
			: __("Your {0} extra credits are used after that.", [extra]);
	}
	return single
		? __("Your 1 extra credit is used after that, but won't cover the rest of the cycle at this pace.")
		: __(
				"Your {0} extra credits are used after that, but won't cover the rest of the cycle at this pace.",
				[extra],
			);
}

/** The warning's two sentences, or null when there is nothing to warn about. */
const banner = computed(() => {
	if (noPlanCredits.value) {
		// A balance under one credit still admits a request, so nothing is said about carrying on.
		const fraction = props.creditBalance > 0 && props.creditBalance < 1;
		const next = dates.value.overdue || fraction ? "" : usedUpNext(props.creditBalance);
		return [__("Your plan includes no credits."), next];
	}
	if (limit.value === null) return null;
	if (used.value >= limit.value) {
		// An overdue cycle may be unpaid, and payments can refuse such a subscription even its extra
		// credits, so nothing is said about what carries on.
		const next = dates.value.overdue ? "" : usedUpNext(props.creditBalance);
		return [__("This cycle's plan credits are used up."), next];
	}
	const days = pace.value?.daysToOut;
	if (!days) return null;
	const lead =
		days === 1
			? __("At this pace the plan credits run out in about a day.")
			: __("At this pace the plan credits run out in about {0} days.", [days]);
	return [lead, runningOutNext(props.creditBalance, pace.value.projected - limit.value)];
});
</script>

<style scoped>
.usage-hero {
	display: grid;
	/* A grid track is as wide as its content unless told otherwise. */
	grid-template-columns: minmax(0, 1fr);
	gap: 1rem;
	margin-bottom: 1.5rem;
}

.hero-banner {
	margin: 0;
	padding: 0.75rem 1rem;
	font-size: 0.875rem;
	font-weight: 600;
	color: var(--ql-danger);
	background: var(--ql-surface);
	border: 1px solid var(--ql-danger);
	border-radius: 0.75rem;
}

/* The side cards drop below the plan card once it would be narrower than its basis. */
.hero-columns {
	display: flex;
	flex-wrap: wrap;
	gap: 1rem;
}

.hero-card {
	flex: 2 1 26rem;
	min-width: 0;
	background: var(--ql-surface);
	border: 1px solid var(--ql-border);
	border-radius: 0.75rem;
	padding: 1.25rem;
}

.hero-side {
	flex: 1 1 15rem;
	min-width: 0;
	display: flex;
	flex-direction: column;
	gap: 1rem;
}

.hero-period {
	margin: 0;
	font-size: 0.875rem;
	color: var(--ql-text-secondary);
}

.hero-headline {
	margin: 0.25rem 0 0.875rem;
	font-size: 1.125rem;
	color: var(--ql-text-muted);
}

.hero-figure {
	font-size: 2.25rem;
	font-weight: 700;
	line-height: 1.1;
	color: var(--ql-text);
	font-variant-numeric: tabular-nums;
}

.hero-forecast {
	margin: 0.875rem 0 0;
	font-size: 0.875rem;
	color: var(--ql-text-secondary);
}

.hero-forecast b {
	color: var(--ql-text);
}

@media (max-width: 520px) {
	.hero-figure {
		font-size: 1.875rem;
	}

	/* The words go under the figure. */
	.hero-caption {
		display: block;
		font-size: 0.875rem;
	}
}
</style>
