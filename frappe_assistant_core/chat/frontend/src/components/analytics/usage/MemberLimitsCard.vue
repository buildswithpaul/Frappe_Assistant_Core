<template>
	<div v-if="show" class="limit-card" :class="{ inline }" data-test="members-at-limit">
		<div class="card-label">{{ __("Member limits") }}</div>
		<div class="card-value">{{ limitText }}</div>
		<router-link class="manage-link" to="/settings/users">{{ __("Manage limits") }}</router-link>
	</div>
</template>

<script setup>
import { computed } from "vue";
import { __ } from "@/utils/i18n";

const props = defineProps({
	// A count, or a lower bound such as "3+" from membersAtLimitLabel; null when unknown.
	membersAtLimit: { type: [Number, String], default: null },
	// A row at the foot of the plan card, not a card of its own.
	inline: { type: Boolean, default: false },
});

const show = computed(() => props.membersAtLimit !== null && Number(props.membersAtLimit) !== 0);

// A string means the list was capped (e.g. "100+"), so it is always plural.
const limitText = computed(() =>
	Number(props.membersAtLimit) === 1 && typeof props.membersAtLimit === "number"
		? __("1 member at their limit")
		: __("{0} members at their limit", [props.membersAtLimit]),
);
</script>

<style scoped>
.limit-card {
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
	font-size: 1.125rem;
	font-weight: 600;
	color: var(--ql-text);
}

.manage-link {
	display: inline-block;
	margin-top: 0.75rem;
	font-size: 0.8125rem;
	font-weight: 500;
	color: var(--ql-accent);
}

.limit-card.inline {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 0.375rem 0.75rem;
	margin-top: 0.875rem;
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

.inline .manage-link {
	margin: 0 0 0 auto;
}
</style>
