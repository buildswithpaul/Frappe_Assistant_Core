<template>
	<div class="spend-tools">
		<!-- Only the Spender view can be filtered; the toggle keeps its place without the chips. -->
		<div class="chips" role="group" :aria-label="__('Filter by group')">
			<template v-if="view === 'spender'">
				<button
					v-for="chip in chips"
					:key="chip.key ?? 'all'"
					type="button"
					class="chip"
					:class="{ active: filter === chip.key }"
					:aria-pressed="filter === chip.key"
					data-test="chip"
					@click="emit('update:filter', chip.key)"
				>
					{{ chip.label }}
				</button>
			</template>
		</div>
		<SegmentedToggle
			class="view-toggle"
			:model-value="view"
			:options="VIEWS"
			:label="__('Show spending by')"
			@update:model-value="emit('update:view', $event)"
		/>
	</div>
</template>

<script setup>
/** The spend table's group chips and its Spender, Model or Conversation toggle. */
import { __ } from "@/utils/i18n";
import SegmentedToggle from "./SegmentedToggle.vue";

const VIEWS = [
	{ value: "spender", label: __("Spender") },
	{ value: "model", label: __("Model") },
	{ value: "conversation", label: __("Conversation") },
];

defineProps({
	// [{key, label}], key null for every group.
	chips: { type: Array, required: true },
	// The chosen chip's key.
	filter: { type: String, default: null },
	view: { type: String, required: true },
});

const emit = defineEmits(["update:filter", "update:view"]);
</script>

<style scoped>
.spend-tools {
	display: flex;
	flex-wrap: wrap;
	justify-content: space-between;
	gap: 0.75rem;
	margin-bottom: 0.75rem;
}

.chips {
	display: flex;
	flex-wrap: wrap;
	gap: 0.5rem;
}

.chip {
	font: inherit;
	font-size: 0.8125rem;
	font-weight: 600;
	color: var(--ql-text-secondary);
	cursor: pointer;
	padding: 0.3125rem 0.8125rem;
	background: var(--ql-surface);
	border: 1px solid var(--ql-border-hover);
	border-radius: 999px;
}

.chip.active {
	color: var(--ql-accent);
	background: var(--ql-accent-soft);
	border-color: var(--ql-accent);
}

/* Stays at the end of its line when the chips are gone or have wrapped above it. */
.view-toggle {
	margin-left: auto;
}
</style>
