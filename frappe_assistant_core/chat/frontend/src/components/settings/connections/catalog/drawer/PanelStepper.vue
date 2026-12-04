<template>
	<ol class="panel-stepper" :aria-label="__('Progress')" data-test="stepper">
		<li
			v-for="(step, index) in steps"
			:key="step.key"
			class="panel-stepper__step"
			:data-step="step.key"
			:data-state="stateOf(index)"
			:aria-current="stateOf(index) === 'current' ? 'step' : undefined"
		>
			<span class="panel-stepper__dot" aria-hidden="true">
				<svg v-if="stateOf(index) === 'done'" viewBox="0 0 12 12" class="panel-stepper__check">
					<path d="M2.6 6.4 5 8.8 9.4 3.6" />
				</svg>
				<template v-else>{{ index + 1 }}</template>
			</span>
			<span class="panel-stepper__label">{{ step.label }}</span>
			<span v-if="stateOf(index) === 'done'" class="panel-stepper__sr">{{ __("Done") }}</span>
		</li>
	</ol>
</template>

<script setup>
import { computed } from "vue";
import { __ } from "@/utils/i18n";

// The panel's progress line (Choose, Sign in, Review). Steps before the current one read as done;
// a current key the list does not hold (the panel's final Done step) leaves all of them done.
const props = defineProps({
	// { key, label } in order.
	steps: { type: Array, required: true },
	current: { type: String, required: true },
});

const currentIndex = computed(() => {
	const index = props.steps.findIndex((step) => step.key === props.current);
	return index === -1 ? props.steps.length : index;
});

function stateOf(index) {
	if (index < currentIndex.value) return "done";
	return index === currentIndex.value ? "current" : "upcoming";
}
</script>

<style scoped>
.panel-stepper {
	display: flex;
	align-items: center;
	gap: 6px;
	flex: 1;
	margin: 0;
	padding: 0;
	list-style: none;
	font-size: 12px;
	color: var(--ql-text-secondary);
}

/* Relative, so the screen-reader "Done" is clipped against its own step. */
.panel-stepper__step {
	position: relative;
	display: inline-flex;
	align-items: center;
	gap: 6px;
	white-space: nowrap;
}

/* A rule between steps, drawn by the step after it. */
.panel-stepper__step + .panel-stepper__step::before {
	content: "";
	width: 18px;
	height: 1px;
	background: var(--ql-border-strong, var(--ql-border));
}

.panel-stepper__dot {
	display: grid;
	place-items: center;
	width: 18px;
	height: 18px;
	border-radius: 50%;
	font-size: 11px;
	font-weight: 600;
	background: var(--ql-subtle);
	color: var(--ql-text-secondary);
}

.panel-stepper__step[data-state="current"] {
	color: var(--ql-text);
}

.panel-stepper__step[data-state="current"] .panel-stepper__dot {
	background: var(--ql-accent);
	color: var(--ql-surface);
}

.panel-stepper__step[data-state="done"] .panel-stepper__dot {
	background: var(--ql-accent-soft);
	color: var(--ql-accent);
}

.panel-stepper__check {
	width: 11px;
	height: 11px;
	fill: none;
	stroke: currentColor;
	stroke-width: 1.8;
	stroke-linecap: round;
	stroke-linejoin: round;
}

.panel-stepper__sr {
	position: absolute;
	width: 1px;
	height: 1px;
	overflow: hidden;
	clip: rect(0 0 0 0);
	white-space: nowrap;
}

@media (max-width: 640px) {
	/* Only the current label stays on a phone: three would not fit beside the close button. */
	.panel-stepper__step:not([data-state="current"]) .panel-stepper__label {
		display: none;
	}
}
</style>
