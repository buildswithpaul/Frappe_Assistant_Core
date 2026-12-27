<template>
	<ul class="bar-list">
		<li v-for="row in rows" :key="row.key" class="bar-row" data-test="bar">
			<span class="bar-label">{{ row.label }}</span>
			<ShareBar :segments="[{ key: row.key, value: row.value, token }]" :max="max" />
			<b class="bar-value">{{ row.text }}</b>
		</li>
	</ul>
</template>

<script setup>
/** Labelled bars, each measured against the longest. */
import { computed } from "vue";
import ShareBar from "./ShareBar.vue";

const props = defineProps({
	// [{key, label, value, text}], in the order shown.
	rows: { type: Array, required: true },
	// The bars' colour, a CSS custom property.
	token: { type: String, default: "--ql-accent" },
});

const max = computed(() => Math.max(...props.rows.map((row) => row.value)));
</script>

<style scoped>
/* One grid for the whole list: its tracks are then the same length, and the bars compare. */
.bar-list {
	display: grid;
	grid-template-columns: minmax(0, 8rem) minmax(0, 1fr) auto;
	column-gap: 0.625rem;
	list-style: none;
	margin: 0;
	padding: 0;
}

.bar-row {
	display: grid;
	grid-column: 1 / -1;
	grid-template-columns: subgrid;
	align-items: center;
	padding: 0.25rem 0;
}

.bar-label {
	color: var(--ql-text-secondary);
	overflow-wrap: anywhere;
}

.bar-value {
	font-variant-numeric: tabular-nums;
	white-space: nowrap;
	text-align: right;
}
</style>
