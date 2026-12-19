<template>
	<div class="flow-stop">
		<button v-if="!confirming" type="button" class="flow-stop-link" data-test="flow-stop" @click="confirming = true">
			{{ __("Stop using FAC Cloud in Flow") }}
		</button>
		<div v-else class="flow-stop-confirm" role="alertdialog" data-test="flow-stop-prompt">
			<p class="flow-stop-text">
				{{ __("Stop using FAC Cloud in Flow? Flow loses FAC Cloud's models, and the key it was given is revoked.") }}
			</p>
			<div class="flow-stop-actions">
				<Button variant="subtle" :disabled="busy" data-test="flow-stop-cancel" @click="confirming = false">
					{{ __("Cancel") }}
				</Button>
				<Button variant="solid" theme="red" :loading="busy" data-test="flow-stop-confirm" @click="emit('stop')">
					{{ __("Stop using FAC Cloud in Flow") }}
				</Button>
			</div>
		</div>
	</div>
</template>

<script setup>
import { ref } from "vue";
import { Button } from "frappe-ui";
import { __ } from "@/utils/i18n";

defineProps({
	busy: { type: Boolean, default: false },
});

const emit = defineEmits(["stop"]);
// Once Flow has stopped, the page no longer shows this, so the prompt needs no closing.
const confirming = ref(false);
</script>

<style scoped>
.flow-stop-link {
	padding: 0;
	border: 0;
	background: none;
	font-size: 13px;
	color: var(--ql-text-muted);
	text-decoration: underline;
	text-underline-offset: 2px;
	cursor: pointer;
}

.flow-stop-link:hover,
.flow-stop-link:focus-visible {
	color: var(--ql-danger);
}

.flow-stop-confirm {
	display: flex;
	flex-direction: column;
	gap: 8px;
	padding-top: 12px;
	border-top: 1px solid var(--ql-border);
}

.flow-stop-text {
	margin: 0;
	font-size: 13px;
	line-height: 1.5;
	color: var(--ql-text-secondary);
}

.flow-stop-actions {
	display: flex;
	flex-wrap: wrap;
	gap: 8px;
}
</style>
