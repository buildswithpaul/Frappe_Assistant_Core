<template>
	<div class="my-usage">
		<!-- The band is the current allowance, so the previous month has none. -->
		<MyCreditsBand v-if="!isPrevious" />

		<div v-if="loading" class="analytics-state">
			<div class="loading-spinner"></div>
			<p>{{ __("Loading usage data...") }}</p>
		</div>

		<div v-else-if="error" class="analytics-state">
			<p>{{ error }}</p>
			<button class="retry-btn" @click="loadData()">{{ __("Retry") }}</button>
		</div>

		<p v-else-if="!shownWindow" class="usage-notice">
			{{ __("Usage details aren't available from FAC Cloud right now") }}
		</p>

		<template v-else>
			<section v-if="isPrevious" class="my-total" data-test="my-total">
				<p class="my-total-period">{{ periodText }}</p>
				<p class="my-total-headline">
					{{ headline[0] }}<span class="my-total-figure">{{ formatCredits(total) }}</span
					>{{ headline[1] }}
				</p>
			</section>
			<MySpendCard :window="shownWindow" :previous="isPrevious" :flow="data.flow === true" />
		</template>
	</div>
</template>

<script setup>
import { computed, onMounted } from "vue";
import { formatResetDate } from "@/components/spotlight/spotlightRules";
import MyCreditsBand from "./MyCreditsBand.vue";
import MySpendCard from "./MySpendCard.vue";
import { formatCredits } from "./usageHelpers";
import { groupTotals } from "./usageMath";
import { useAnalyticsData } from "@/composables/useAnalyticsData";
import { useUserStore } from "@/stores/userStore";
import { __, MARK, splitAround } from "@/utils/i18n";

const props = defineProps({
	// "cycle" or "previous": which of the breakdown's two windows the page shows.
	period: { type: String, default: "cycle" },
});

const userStore = useUserStore();

const { loading, error, data, loadData } = useAnalyticsData({ scope: "me" });

const isPrevious = computed(() => props.period === "previous");
// Null while loading, on error and when FAC Cloud sends no breakdown, or one without this window.
const shownWindow = computed(() => {
	if (loading.value || error.value) return null;
	const window = data.value?.breakdown?.[props.period];
	return window?.start ? window : null;
});

// The previous month's dates and the member's own total; a member's window carries no counter.
const periodText = computed(() =>
	__("{0} to {1}", [formatResetDate(shownWindow.value.start), formatResetDate(shownWindow.value.end)]),
);
const total = computed(() => groupTotals(shownWindow.value.spenders).total);
const headline = computed(() =>
	splitAround(
		Math.round(total.value) === 1 ? __("{0} credit used", [MARK]) : __("{0} credits used", [MARK]),
	),
);

loadData();

// Boot may have seeded both, but they can be stale; always refresh.
onMounted(() => {
	userStore.loadQuota();
	userStore.loadMyCreditStatus();
});
</script>

<style scoped>
.my-total {
	margin-bottom: 1rem;
	padding: 1.25rem;
	background: var(--ql-surface);
	border: 1px solid var(--ql-border);
	border-radius: 0.75rem;
}

.my-total-period {
	margin: 0;
	font-size: 0.875rem;
	color: var(--ql-text-secondary);
}

.my-total-headline {
	margin: 0.25rem 0 0;
	color: var(--ql-text-secondary);
}

.my-total-figure {
	font-size: 1.75rem;
	font-weight: 700;
	color: var(--ql-text);
	font-variant-numeric: tabular-nums;
}

.usage-notice {
	margin: 0;
	padding: 2rem 1rem;
	text-align: center;
	font-size: 0.875rem;
	color: var(--ql-text-secondary);
}

.analytics-state {
	display: flex;
	flex-direction: column;
	align-items: center;
	padding: 4rem 2rem;
	text-align: center;
	color: var(--ql-text-muted);
	font-size: 0.875rem;
}

.loading-spinner {
	width: 32px;
	height: 32px;
	border: 3px solid var(--ql-border);
	border-top-color: var(--ql-accent);
	border-radius: 50%;
	animation: spin 0.8s linear infinite;
	margin-bottom: 1rem;
}

@keyframes spin {
	to {
		transform: rotate(360deg);
	}
}

.retry-btn {
	margin-top: 1rem;
	padding: 0.5rem 1rem;
	font-size: 0.875rem;
	color: var(--ql-accent);
	background: transparent;
	border: 1px solid var(--ql-accent);
	border-radius: 0.375rem;
	cursor: pointer;
}
</style>
