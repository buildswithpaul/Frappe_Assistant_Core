<template>
	<ul class="bar-list">
		<li v-for="row in shown" :key="row.key" class="bar-row" data-test="bar">
			<span class="bar-label">{{ row.label }}</span>
			<ShareBar :segments="[{ key: row.key, value: row.value, token }]" :max="max" />
			<b class="bar-value">{{ row.text }}</b>
		</li>
		<li v-if="small.length" class="bar-row more-row">
			<button
				type="button"
				class="more-toggle"
				:aria-expanded="open"
				data-test="smaller-items"
				@click="open = !open"
			>
				{{ __("{0} smaller items", [small.length]) }}
				<span class="more-chevron" aria-hidden="true">›</span>
			</button>
			<b class="bar-value" data-test="smaller-total">{{ format(smallTotal) }}</b>
		</li>
	</ul>
</template>

<script setup>
/** Labelled bars, each measured against the longest. The very small ones wait behind one row. */
import { computed, ref, watch } from "vue";
import { __ } from "@/utils/i18n";
import ShareBar from "./ShareBar.vue";
import { formatCredits } from "./usageHelpers";

// An item under this share of the list counts as small.
const SMALL_SHARE = 0.01;

const props = defineProps({
	// [{key, label, value, text}], in the order shown.
	rows: { type: Array, required: true },
	// The bars' colour, a CSS custom property.
	token: { type: String, default: "--ql-accent" },
	// Writes a sum of values the way each row's `text` is written.
	format: { type: Function, default: formatCredits },
});

const sum = (rows) => rows.reduce((total, row) => total + row.value, 0);
const max = computed(() => Math.max(...props.rows.map((row) => row.value)));

// One small item takes no more room than the row that would hide it.
const small = computed(() => {
	const limit = sum(props.rows) * SMALL_SHARE;
	const under = props.rows.filter((row) => row.value < limit);
	return under.length > 1 ? under : [];
});
const smallTotal = computed(() => sum(small.value));

const open = ref(false);
watch(
	() => props.rows.map((row) => row.key).join("\n"),
	() => (open.value = false),
);
const shown = computed(() =>
	open.value ? props.rows : props.rows.filter((row) => !small.value.includes(row)),
);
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

.more-toggle {
	grid-column: 1 / 3;
	justify-self: start;
	padding: 0;
	border: none;
	background: none;
	font: inherit;
	font-size: 0.8125rem;
	color: var(--ql-text-muted);
	cursor: pointer;
}

.more-toggle:hover {
	color: var(--ql-accent);
}

.more-chevron {
	display: inline-block;
}

.more-toggle[aria-expanded="true"] .more-chevron {
	transform: rotate(90deg);
}

.more-row .bar-value {
	font-size: 0.8125rem;
	font-weight: 400;
	color: var(--ql-text-muted);
}
</style>
