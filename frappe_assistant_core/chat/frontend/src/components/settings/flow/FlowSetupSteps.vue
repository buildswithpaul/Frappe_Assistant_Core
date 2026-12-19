<template>
	<ol class="flow-steps" data-test="flow-steps">
		<li :class="['flow-step', { 'is-done': registered }]" data-test="flow-step-connect">
			<span class="flow-step-mark" aria-hidden="true">{{ registered ? "✓" : "1" }}</span>
			<div class="flow-step-body">
				<p class="flow-step-title">{{ __("Connect FAC Cloud") }}</p>
				<p class="flow-step-text">
					{{ registered ? __("Done. This site is connected.") : __("Connect this site to FAC Cloud first. It takes a minute.") }}
				</p>
				<Button v-if="!registered" variant="solid" data-test="flow-register" @click="emit('register')">
					{{ __("Register this site") }}
				</Button>
			</div>
		</li>

		<li :class="['flow-step', { 'is-done': on }]" data-test="flow-step-enable">
			<span class="flow-step-mark" aria-hidden="true">{{ on ? "✓" : "2" }}</span>
			<div class="flow-step-body">
				<p class="flow-step-title">{{ __("Turn it on in Flow") }}</p>
				<p v-if="on" class="flow-step-text">{{ __("Done. Flow uses FAC Cloud.") }}</p>
				<p v-else-if="otherServer" class="flow-step-text" role="note" data-test="flow-other-server">
					{{ __("Flow already uses another OpenAI-compatible server. Remove it in Flow's model settings, then come back.") }}
				</p>
				<template v-else>
					<p class="flow-step-text">{{ __("One click. You can stop at any time.") }}</p>
					<Button
						v-if="registered"
						variant="solid"
						:loading="busy"
						data-test="flow-enable"
						@click="emit('enable')"
					>
						{{ __("Enable FAC Cloud in Flow") }}
					</Button>
				</template>
			</div>
		</li>

		<li :class="['flow-step', { 'is-done': on }]" data-test="flow-step-done">
			<span class="flow-step-mark" aria-hidden="true">{{ on ? "✓" : "3" }}</span>
			<div class="flow-step-body">
				<p class="flow-step-title">{{ __("What Flow uses") }}</p>
				<p class="flow-step-text" data-test="flow-models">{{ modelsLine(models) }}</p>
			</div>
		</li>
	</ol>
</template>

<script setup>
import { Button } from "frappe-ui";
import { __ } from "@/utils/i18n";
import { modelsLine } from "./flowState";

defineProps({
	registered: { type: Boolean, default: false },
	on: { type: Boolean, default: false },
	otherServer: { type: Boolean, default: false },
	busy: { type: Boolean, default: false },
	// get_flow_status's `models` ({chat, helper} titles), set once Flow uses FAC Cloud.
	models: { type: Object, default: null },
});

const emit = defineEmits(["register", "enable"]);
</script>

<style scoped>
.flow-steps {
	display: flex;
	flex-direction: column;
	gap: 16px;
	margin: 0;
	padding: 0;
	list-style: none;
}

.flow-step {
	display: flex;
	gap: 12px;
	align-items: flex-start;
}

.flow-step-mark {
	display: inline-flex;
	flex: none;
	align-items: center;
	justify-content: center;
	width: 24px;
	height: 24px;
	border: 1px solid var(--ql-border);
	border-radius: 50%;
	font-size: 12px;
	font-weight: 600;
	color: var(--ql-text-secondary);
	background: var(--ql-bg);
}

.flow-step.is-done .flow-step-mark {
	border-color: var(--ql-success);
	color: var(--ql-success);
}

.flow-step-body {
	display: flex;
	flex-direction: column;
	gap: 6px;
	min-width: 0;
	align-items: flex-start;
}

.flow-step-title {
	margin: 2px 0 0;
	font-size: 14px;
	font-weight: 600;
	color: var(--ql-text);
}

.flow-step-text {
	margin: 0;
	font-size: 13px;
	line-height: 1.5;
	color: var(--ql-text-secondary);
}
</style>
