<template>
	<div class="view-switch" role="group" :aria-label="__('Connections view')" data-test="view-switch">
		<button
			v-for="option in options"
			:key="option.value"
			type="button"
			class="view-switch__option"
			:class="{ 'is-active': modelValue === option.value }"
			:aria-pressed="modelValue === option.value"
			:data-test="`view-${option.value}`"
			@click="$emit('update:modelValue', option.value)"
		>
			{{ option.label }}
		</button>
	</div>
</template>

<script setup>
import { computed } from "vue";
import { __ } from "@/utils/i18n";

const props = defineProps({
	modelValue: { type: String, required: true },
	// null until the list has loaded: a count of 0 there would be a false claim.
	connectedCount: { type: Number, default: null },
});

defineEmits(["update:modelValue"]);

const options = computed(() => [
	{
		value: "connected",
		label: props.connectedCount === null ? __("Connected") : __("Connected · {0}", [props.connectedCount]),
	},
	{ value: "browse", label: __("Browse apps") },
]);
</script>

<style scoped>
.view-switch {
	display: inline-flex;
	align-self: flex-start;
	max-width: 100%;
	padding: 3px;
	border: 1px solid var(--ql-border);
	border-radius: var(--ql-radius-md);
	background: var(--ql-subtle);
}

.view-switch__option {
	padding: 5px 14px;
	border: 1px solid transparent;
	border-radius: var(--ql-radius-sm);
	background: transparent;
	font: inherit;
	font-size: 0.8125rem;
	white-space: nowrap;
	color: var(--ql-text-secondary);
	cursor: pointer;
	transition: background-color 0.12s ease, color 0.12s ease;
}

.view-switch__option:hover:not(.is-active) {
	color: var(--ql-text);
}

.view-switch__option:focus-visible {
	outline: 2px solid var(--ql-accent);
	outline-offset: 1px;
}

.view-switch__option.is-active {
	border-color: var(--ql-border);
	background: var(--ql-surface);
	font-weight: 600;
	color: var(--ql-text);
}
</style>
