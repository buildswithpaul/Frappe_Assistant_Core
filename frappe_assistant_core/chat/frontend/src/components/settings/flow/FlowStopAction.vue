<template>
	<div class="flow-stop">
		<template v-if="!confirming">
			<p class="flow-stop-text">{{ __("Takes FAC Cloud out of Flow and revokes its key.") }}</p>
			<Button variant="outline" theme="red" data-test="flow-stop" @click="confirming = true">
				{{ __("Stop using FAC Cloud in Flow") }}
			</Button>
		</template>
		<div v-else class="flow-stop-confirm" role="alertdialog" data-test="flow-stop-prompt">
			<p class="flow-stop-text">{{ question }}</p>
			<div class="flow-stop-actions">
				<Button variant="subtle" :disabled="busy" data-test="flow-stop-cancel" @click="confirming = false">
					{{ __("Cancel") }}
				</Button>
				<Button variant="solid" theme="red" :loading="busy" data-test="flow-stop-confirm" @click="emit('stop')">
					{{ otherModel ? __("Stop using FAC Cloud in Flow") : __("Stop anyway") }}
				</Button>
			</div>
		</div>
	</div>
</template>

<script setup>
import { computed, ref } from "vue";
import { Button } from "frappe-ui";
import { __ } from "@/utils/i18n";

const props = defineProps({
	busy: { type: Boolean, default: false },
	// Whether Flow has a model of its own for the Assistant to move to.
	otherModel: { type: Boolean, default: false },
});

const emit = defineEmits(["stop"]);
// Once Flow has stopped, the page no longer shows this, so the prompt needs no closing.
const confirming = ref(false);

const question = computed(() =>
	props.otherModel
		? __("Stop using FAC Cloud in Flow? Flow's Assistant moves to your other model, and the key is revoked.")
		: __("Stop using FAC Cloud in Flow? Flow has no other model, so its Assistant won't answer until you add one.")
);
</script>

<style scoped>
.flow-stop,
.flow-stop-confirm {
	display: flex;
	flex-direction: column;
	align-items: flex-start;
	gap: var(--ql-space-3);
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
