<template>
	<!-- The row gives the figure; this only shows its shape over the window. -->
	<svg class="sparkline" viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden="true">
		<polyline
			fill="none"
			stroke-width="2"
			vector-effect="non-scaling-stroke"
			:points="points"
			:style="{ stroke: `var(${token})` }"
		/>
	</svg>
</template>

<script setup>
import { computed } from "vue";

const props = defineProps({
	// Credits for each day of the window, oldest first.
	values: { type: Array, required: true },
	// The CSS custom property that colours the line.
	token: { type: String, required: true },
});

const points = computed(() => {
	// A line needs two points, and a cycle has one day on the day it starts.
	const [first = 0] = props.values;
	const series = props.values.length > 1 ? props.values : [first, first];
	const max = Math.max(...series) || 1;
	return series
		.map((value, i) => `${(i / (series.length - 1)) * 100},${22 - (value / max) * 20}`)
		.join(" ");
});
</script>

<style scoped>
.sparkline {
	display: block;
	width: 100%;
	max-width: 100px;
	height: 24px;
}
</style>
