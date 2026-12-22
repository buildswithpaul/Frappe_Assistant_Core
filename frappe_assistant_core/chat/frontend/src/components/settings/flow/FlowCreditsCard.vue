<template>
	<FlowCard :title="__('Credits this month')">
		<FlowUsageNotice :flow="flow" />

		<template v-if="plan">
			<div
				v-if="!plan.is_unlimited && plan.credit_quota > 0"
				class="flow-credits__bar"
				role="progressbar"
				:aria-label="__('Plan credits used by this site')"
				aria-valuemin="0"
				aria-valuemax="100"
				:aria-valuenow="usedPercent"
			>
				<span
					:class="['flow-credits__fill', { 'is-paused': flow?.paused }]"
					:style="{ width: `${usedPercent}%` }"
				/>
			</div>
			<p class="flow-credits__text" data-test="flow-plan-credits">{{ planLine }}</p>
			<p v-if="bought > 0" class="flow-credits__text" data-test="flow-bought-credits">
				{{ __("Plus {0} bought credits.", [format(bought)]) }}
			</p>
		</template>

		<p class="flow-credits__text" data-test="flow-note">{{ __("Everyone on this site uses the same credits.") }}</p>
	</FlowCard>
</template>

<script setup>
import { computed } from "vue";
import { __ } from "@/utils/i18n";
import FlowUsageNotice from "../billing/FlowUsageNotice.vue";
import FlowCard from "./FlowCard.vue";

const props = defineProps({
	// AR's usage.flow, or null when it cannot say.
	flow: { type: Object, default: null },
	// AR's usage.usage: the whole site's plan credits.
	plan: { type: Object, default: null },
	// Credits bought on top of the plan.
	bought: { type: Number, default: 0 },
});

const format = (value) => Number(value || 0).toLocaleString(undefined, { maximumFractionDigits: 1 });

// Over 100 once the plan is overspent.
const usedPercent = computed(() => Math.min(100, Math.round(Number(props.plan?.usage_percentage || 0))));

const planLine = computed(() =>
	props.plan.is_unlimited
		? __("This site's plan has unlimited credits.")
		: __("{0} of {1} plan credits left for this site.", [
				format(props.plan.remaining),
				format(props.plan.credit_quota),
			])
);
</script>

<style scoped>
.flow-credits__bar {
	height: 8px;
	overflow: hidden;
	border-radius: 999px;
	background: var(--ql-subtle);
}

.flow-credits__fill {
	display: block;
	height: 100%;
	background: var(--ql-accent);
}

.flow-credits__fill.is-paused {
	background: var(--ql-warning);
}

.flow-credits__text {
	margin: 0;
	font-size: 0.8125rem;
	line-height: 1.5;
	color: var(--ql-text-secondary);
}

/* The Credits tab boxes the notice; here the card already does. */
:deep(.flow-notice) {
	margin: 0;
	padding: 0;
	border: 0;
	background: none;
}

:deep(.flow-notice-text) {
	font-size: 1rem;
	font-weight: 600;
}

:deep(.flow-notice-paused) {
	font-size: 0.8125rem;
}
</style>
