<template>
	<div class="extra-card" :class="{ inline }">
		<div class="card-label">{{ __("Extra credits") }}</div>
		<div class="card-value">{{ hasBalance ? formatCredits(balance) : "\u2014" }}</div>
		<div class="card-sub">{{ __("Used automatically once the monthly allowance runs out. They carry over.") }}</div>
		<button type="button" class="buy-btn" data-test="buy-credits" @click="emit('buy-credits')">
			{{ __("Buy credits") }}
		</button>
	</div>
</template>

<script setup>
import { computed } from "vue";
import { __ } from "@/utils/i18n";
import { formatCredits } from "./usageHelpers";

const props = defineProps({
	// Boot data carries no balance; an unknown balance reads "—", never "0".
	balance: { type: Number, default: null },
	// A row at the foot of the plan card, not a card of its own.
	inline: { type: Boolean, default: false },
});

const hasBalance = computed(() => props.balance !== null && props.balance !== undefined);

const emit = defineEmits(["buy-credits"]);
</script>

<style scoped>
.extra-card {
	background: var(--ql-surface);
	border: 1px solid var(--ql-border);
	border-radius: 0.75rem;
	padding: 1.25rem;
}

.card-label {
	font-size: 0.75rem;
	font-weight: 500;
	color: var(--ql-text-muted);
	text-transform: uppercase;
	letter-spacing: 0.05em;
	margin-bottom: 0.5rem;
}

.card-value {
	font-size: 1.75rem;
	font-weight: 700;
	color: var(--ql-text);
	line-height: 1.2;
	font-variant-numeric: tabular-nums;
}

.card-sub {
	font-size: 0.75rem;
	color: var(--ql-text-muted);
	margin-top: 0.25rem;
}

.buy-btn {
	margin-top: 0.75rem;
	padding: 0.375rem 0.75rem;
	border-radius: 0.5rem;
	border: 1px solid var(--ql-border);
	background: var(--ql-surface);
	color: var(--ql-text);
	font-size: 0.8125rem;
	font-weight: 500;
	cursor: pointer;
}

.buy-btn:hover {
	border-color: var(--ql-accent);
	color: var(--ql-accent);
}

.extra-card.inline {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 0.375rem 0.75rem;
	margin-top: 1rem;
	padding: 0.875rem 0 0;
	background: none;
	border: none;
	border-top: 1px solid var(--ql-border);
	border-radius: 0;
}

.inline .card-label {
	margin: 0;
	font-size: 0.875rem;
	font-weight: 400;
	color: var(--ql-text-secondary);
	text-transform: none;
	letter-spacing: normal;
}

.inline .card-value {
	font-size: 0.9375rem;
}

.inline .card-sub {
	flex: 1 1 14rem;
	margin: 0;
}

.inline .buy-btn {
	margin: 0;
}
</style>
