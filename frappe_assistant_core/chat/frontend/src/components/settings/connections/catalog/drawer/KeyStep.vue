<template>
	<form class="key-step" data-test="key-step" @submit.prevent="submit">
		<label class="key-step__field">
			<span class="key-step__label">{{ __("API key") }}</span>
			<input
				v-model="key"
				type="password"
				class="key-step__input"
				autocomplete="off"
				data-test="api-key"
				:disabled="busy"
			/>
		</label>
		<p v-if="keyHelp" class="key-step__help" data-test="key-help">{{ keyHelp }}</p>
		<button
			type="submit"
			class="key-step__submit"
			data-test="test-and-add"
			:disabled="busy || disabled || !key.trim()"
		>
			{{ busy ? __("Testing…") : __("Test and add") }}
		</button>
	</form>
</template>

<script setup>
import { ref } from "vue";
import { __ } from "@/utils/i18n";

defineProps({
	keyHelp: { type: String, default: "" },
	busy: { type: Boolean, default: false },
	// No app chosen yet: there is nothing to test the key against.
	disabled: { type: Boolean, default: false },
});

const emit = defineEmits(["submit"]);

const key = ref("");

function submit() {
	const value = key.value.trim();
	if (value) emit("submit", value);
}
</script>

<style scoped>
.key-step {
	display: flex;
	flex-direction: column;
	gap: var(--ql-space-2);
}

.key-step__field {
	display: flex;
	flex-direction: column;
	gap: 4px;
}

.key-step__label {
	font-size: 0.75rem;
	font-weight: 600;
	color: var(--ql-text-muted);
}

.key-step__input {
	padding: 7px 10px;
	border: 1px solid var(--ql-border);
	border-radius: var(--ql-radius-sm);
	background: var(--ql-surface);
	font: inherit;
	font-size: 0.875rem;
	color: var(--ql-text);
}

.key-step__input:focus {
	outline: none;
	border-color: var(--ql-accent);
}

.key-step__help {
	margin: 0;
	font-size: 0.75rem;
	line-height: 1.5;
	color: var(--ql-text-muted);
}

.key-step__submit {
	align-self: flex-start;
	padding: 7px 14px;
	border: 1px solid var(--ql-accent);
	border-radius: var(--ql-radius-sm);
	background: var(--ql-accent);
	font: inherit;
	font-size: 0.8125rem;
	color: var(--ql-surface);
	cursor: pointer;
}

.key-step__submit:disabled {
	cursor: not-allowed;
	opacity: 0.55;
}
</style>
