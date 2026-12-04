<template>
	<!-- Enter submits; the panel's footer holds the visible Test and add. -->
	<form class="key-step" data-test="key-step" @submit.prevent="submit">
		<TextInput
			:model-value="modelValue"
			type="password"
			size="md"
			variant="outline"
			:label="__('API key')"
			:disabled="busy"
			data-test="api-key"
			@update:model-value="emit('update:modelValue', $event)"
		>
			<template v-if="keyHelp" #description>
				<span data-test="key-help">{{ keyHelp }}</span>
			</template>
		</TextInput>
	</form>
</template>

<script setup>
import { TextInput } from "frappe-ui";
import { __ } from "@/utils/i18n";

// The key itself lives with the panel, whose footer button submits it too.
const props = defineProps({
	modelValue: { type: String, default: "" },
	keyHelp: { type: String, default: "" },
	busy: { type: Boolean, default: false },
	// No app chosen yet: there is nothing to test the key against.
	disabled: { type: Boolean, default: false },
});

const emit = defineEmits(["update:modelValue", "submit"]);

function submit() {
	const value = props.modelValue.trim();
	if (value && !props.disabled && !props.busy) emit("submit", value);
}
</script>

<style scoped>
.key-step {
	display: flex;
	flex-direction: column;
	gap: var(--ql-space-2);
}
</style>
