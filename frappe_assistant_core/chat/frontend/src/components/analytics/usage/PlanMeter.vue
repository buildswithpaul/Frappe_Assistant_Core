<template>
	<div class="plan-meter">
		<!-- The legend below says everything the bar draws. -->
		<div class="meter" aria-hidden="true">
			<span
				v-for="part in segments"
				:key="part.key"
				class="meter-part"
				:class="{ 'ql-unitemised': part.key === 'gap' }"
				:style="{ width: `${part.width * 100}%`, ...fill(part) }"
				:title="title(part)"
				data-test="segment"
			></span>
			<span v-if="!segments.length || left !== null" class="meter-rest"></span>
		</div>
		<ul class="legend">
			<li v-for="part in parts" :key="part.key" class="legend-item">
				<span
					class="swatch"
					:class="{ 'ql-unitemised': part.key === 'gap' }"
					:style="fill(part)"
					aria-hidden="true"
				></span>
				<span data-test="legend-label">{{ part.label }}</span>
				<template v-if="showCredits">
					<b>{{ formatCredits(part.credits) }}</b>
					<span class="legend-share">{{ percent(part) }}</span>
				</template>
				<b v-else>{{ percent(part) }}</b>
			</li>
		</ul>
	</div>
</template>

<script setup>
import { computed } from "vue";
import { __ } from "@/utils/i18n";
import { formatCredits } from "./usageHelpers";
import { creditsLeft, meterParts, reconcile } from "./usageMath";

const props = defineProps({
	window: { type: Object, required: true },
	// The plan's credits to measure against; null when there is no such figure.
	limit: { type: Number, default: null },
	flowConnected: { type: Boolean, default: false },
});

const parts = computed(() =>
	meterParts(props.window, { limit: props.limit, flowConnected: props.flowConnected }),
);
const segments = computed(() => parts.value.filter((part) => part.width > 0));
// Rows the counter does not include cannot be given in credits beside it, only as shares.
const showCredits = computed(() => reconcile(props.window).kind !== "over");

// The unused track is drawn while the plan has credits left.
const left = computed(() => creditsLeft(props.window, props.limit));

// "Not itemised" is no group: it takes the stylesheet's .ql-unitemised instead of a colour.
const fill = (part) => (part.token ? { backgroundColor: `var(${part.token})` } : {});
// Credits too few to round to 1% must not read as none.
const percent = (part) => {
	const rounded = Math.round(part.share * 100);
	return !rounded && part.credits > 0 ? __("<1%") : __("{0}%", [rounded]);
};
const title = (part) =>
	showCredits.value
		? __("{0}: {1} credits", [part.label, formatCredits(part.credits)])
		: __("{0}: {1}", [part.label, percent(part)]);
</script>

<style scoped>
/* The gaps show the card's surface, so the unused track is an element of its own. */
.meter {
	display: flex;
	gap: 1px;
	height: 12px;
	border-radius: 6px;
	overflow: hidden;
}

.meter-part {
	min-width: 2px;
}

.meter-rest {
	flex: 1 1 0;
	border-radius: 0 6px 6px 0;
	background: var(--ql-track);
	box-shadow: inset 0 0 0 1px var(--ql-track-edge);
}

.meter-rest:first-child {
	border-radius: 6px;
}

.legend {
	display: flex;
	flex-wrap: wrap;
	gap: 0.375rem 1.25rem;
	list-style: none;
	margin: 0.75rem 0 0;
	padding: 0;
	font-size: 0.8125rem;
	color: var(--ql-text-secondary);
}

.legend-item {
	display: flex;
	align-items: center;
	gap: 0.4375rem;
}

.legend-item b {
	color: var(--ql-text);
	font-variant-numeric: tabular-nums;
}

.legend-share {
	font-size: 0.75rem;
	color: var(--ql-text-muted);
}

.swatch {
	width: 10px;
	height: 10px;
	border-radius: 3px;
	flex-shrink: 0;
}
</style>
