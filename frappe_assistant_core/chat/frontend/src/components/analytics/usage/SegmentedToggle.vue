<template>
	<div class="segmented" role="group" :aria-label="label">
		<button
			v-for="option in options"
			:key="option.value"
			type="button"
			class="segment"
			:class="{ active: modelValue === option.value }"
			:aria-pressed="modelValue === option.value"
			:data-test="`view-${option.value}`"
			@click="emit('update:modelValue', option.value)"
		>
			{{ option.label }}
		</button>
	</div>
</template>

<script setup>
/** A small switch between the ways a usage card can show its figures. */
defineProps({
	// The chosen option's value.
	modelValue: { type: String, required: true },
	// [{value, label}]
	options: { type: Array, required: true },
	// Names the group for screen readers.
	label: { type: String, required: true },
});

const emit = defineEmits(["update:modelValue"]);
</script>

<style scoped>
.segmented {
	display: flex;
	padding: 2px;
	background: var(--ql-subtle);
	border: 1px solid var(--ql-border);
	border-radius: var(--ql-radius-md);
}

.segment {
	font: inherit;
	font-size: 0.8125rem;
	font-weight: 600;
	color: var(--ql-text-secondary);
	cursor: pointer;
	padding: 0.25rem 0.75rem;
	background: transparent;
	border: none;
	border-radius: var(--ql-radius-sm);
}

.segment.active {
	color: var(--ql-accent);
	background: var(--ql-surface);
}
</style>
