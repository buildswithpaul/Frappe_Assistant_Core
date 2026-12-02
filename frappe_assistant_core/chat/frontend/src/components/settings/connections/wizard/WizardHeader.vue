<template>
	<div class="wizard-header__bar">
		<PanelStepper :steps="steps" :current="stepKey" />
	</div>
	<h2 :id="headingId" class="wizard-header__title" data-test="wizard-title" tabindex="-1">{{ title }}</h2>
</template>

<script setup>
import { computed } from "vue";
import { __ } from "@/utils/i18n";
import PanelStepper from "../catalog/drawer/PanelStepper.vue";

// The wizard's panel header: the stepper (Address, Sign in, Review) and the flow's title. The
// stepper follows the wizard's state; Added is past the last step, so all three read as done.
const STEP_OF_STATE = {
	entry: "address",
	checking: "address",
	needs_auth: "signin",
	away: "signin",
	review: "review",
	added: "done",
};

const props = defineProps({
	state: { type: String, required: true },
	title: { type: String, required: true },
	headingId: { type: String, required: true },
});

const steps = computed(() => [
	{ key: "address", label: __("Address") },
	{ key: "signin", label: __("Sign in") },
	{ key: "review", label: __("Review") },
]);
const stepKey = computed(() => STEP_OF_STATE[props.state]);
</script>

<style scoped>
/* The stepper's row, as tall as the close button beside it. */
.wizard-header__bar {
	display: flex;
	align-items: center;
	min-height: 1.75rem;
}

.wizard-header__title {
	margin: var(--ql-space-3) 0 0;
	font-family: var(--ql-font-display);
	font-size: 22px;
	font-weight: 600;
	line-height: 1.2;
	color: var(--ql-text);
}

.wizard-header__title:focus {
	outline: none;
}
</style>
