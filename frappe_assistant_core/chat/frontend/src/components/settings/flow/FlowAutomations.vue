<template>
	<FlowCard :title="__('Automations')">
		<ul class="flow-auto">
			<li v-for="item in items" :key="item.field" class="flow-auto__row" :data-test="`flow-auto-${item.field}`">
				<div class="flow-auto__text">
					<span class="flow-auto__name">{{ item.title }}</span>
					<span class="flow-auto__meta">{{ item.text }}</span>
				</div>
				<Switch
					:model-value="states[item.field]"
					:disabled="saving !== null"
					:aria-label="item.title"
					@update:model-value="(value) => emit('toggle', item.field, value)"
				/>
			</li>
		</ul>
		<p class="flow-auto__meta">
			{{ __("Each run spends credits, and reads records with the permissions of whoever switched it on.") }}
		</p>
	</FlowCard>
</template>

<script setup>
import { computed } from "vue";
import { Switch } from "frappe-ui";
import { __ } from "@/utils/i18n";
import FlowCard from "./FlowCard.vue";

const props = defineProps({
	// get_flow_status's `automations`: each trigger switch and whether it is on.
	states: { type: Object, required: true },
	// The switch being saved, or null.
	saving: { type: String, default: null },
});

const emit = defineEmits(["toggle"]);

// The same words FAC Chat Settings uses in Desk, shortened. Times are flow/triggers.py's.
const ITEMS = [
	{
		field: "flow_overdue_invoices",
		title: __("Overdue invoice follow-up"),
		text: __("Weekdays at 9:00. One ToDo per customer with overdue invoices, with a drafted reminder. Nothing is sent."),
	},
	{
		field: "flow_stock_exceptions",
		title: __("Daily stock exceptions"),
		text: __("Daily at 8:00. Negative stock and items at or below their reorder level, in one ToDo."),
	},
];

const items = computed(() => ITEMS.filter((item) => item.field in props.states));
</script>

<style scoped>
.flow-auto {
	display: flex;
	flex-direction: column;
	margin: 0;
	padding: 0;
	list-style: none;
}

.flow-auto__row {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: var(--ql-space-4);
	padding: var(--ql-space-3) 0;
	border-top: 1px solid var(--ql-border);
}

.flow-auto__row:first-child {
	padding-top: 0;
	border-top: 0;
}

.flow-auto__text {
	display: flex;
	flex-direction: column;
	gap: 2px;
	min-width: 0;
}

.flow-auto__name {
	font-size: 0.8125rem;
	font-weight: 600;
	color: var(--ql-text);
}

.flow-auto__meta {
	margin: 0;
	font-size: 0.8125rem;
	line-height: 1.5;
	color: var(--ql-text-secondary);
}
</style>
