<template>
	<section class="my-spend" data-test="my-spend">
		<div class="my-spend-head">
			<h2 class="my-spend-title">{{ __("Where my credits went") }}</h2>
			<SegmentedToggle
				v-if="rows.length"
				v-model="view"
				:options="VIEWS"
				:label="__('Show spending by')"
			/>
		</div>
		<BreakdownBars v-if="rows.length" :rows="rows" />
		<p v-else class="my-spend-note">{{ emptyText }}</p>
		<p v-if="flow" class="my-spend-note">
			{{ __("Flow is billed to the site, so it isn't counted here.") }}
		</p>
	</section>
</template>

<script setup>
/** A member's own credits in one window, by what they were for or by model. */
import { computed, ref } from "vue";
import { sourceLabel } from "@/components/analytics/sourceLabel";
import { formatResetDate } from "@/components/spotlight/spotlightRules";
import { __ } from "@/utils/i18n";
import { formatModelId } from "@/utils/modelLabel";
import BreakdownBars from "./BreakdownBars.vue";
import SegmentedToggle from "./SegmentedToggle.vue";
import { creditRows, noCreditsText } from "./usageHelpers";
import { totalsBy } from "./usageMath";

// Each view's value names the spender field it totals.
const VIEWS = [
	{ value: "sources", label: __("What for") },
	{ value: "models", label: __("Model") },
];
const ROW_LABELS = { sources: sourceLabel, models: formatModelId };

const props = defineProps({
	// The member's `breakdown` window.
	window: { type: Object, required: true },
	previous: { type: Boolean, default: false },
	// The site has Frappe Flow, whose credits no member's figures include.
	flow: { type: Boolean, default: false },
});

// This cycle's band reads the plan's counter, which can hold credits no record does.
const emptyText = computed(() =>
	props.previous
		? noCreditsText(props.window, { previous: true })
		: __("No recorded credits since {0}", [formatResetDate(props.window.start)]),
);

const view = ref("sources");
const rows = computed(() =>
	creditRows(totalsBy(props.window.spenders, view.value), ROW_LABELS[view.value]),
);
</script>

<style scoped>
.my-spend {
	padding: 1.25rem;
	font-size: 0.875rem;
	color: var(--ql-text);
	background: var(--ql-surface);
	border: 1px solid var(--ql-border);
	border-radius: 0.75rem;
}

.my-spend-head {
	display: flex;
	flex-wrap: wrap;
	justify-content: space-between;
	align-items: center;
	gap: 0.75rem;
	margin-bottom: 0.75rem;
}

.my-spend-title {
	margin: 0;
	font-size: 0.9rem;
	font-weight: 600;
}

.my-spend-note {
	margin: 0.875rem 0 0;
	color: var(--ql-text-secondary);
}

@media (max-width: 520px) {
	.my-spend {
		padding: 0.875rem;
	}
}
</style>
