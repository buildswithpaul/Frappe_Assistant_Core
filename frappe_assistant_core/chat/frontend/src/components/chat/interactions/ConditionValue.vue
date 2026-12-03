<template>
	<span class="condition-value">
		<span>{{ describeCondition(expression) }}</span>
		<Button class="condition-toggle" variant="ghost" size="xs" :aria-expanded="open" @click="open = !open">
			{{ open ? __("Hide technical details") : __("Show technical details") }}
		</Button>
		<code v-if="open" class="condition-code">{{ expression }}</code>
	</span>
</template>

<script setup>
import { ref } from "vue";
import { __ } from "@/utils/i18n";
import { Button } from "@/ui/fui";
import { describeCondition } from "./conditions";

defineProps({
	expression: { type: String, required: true },
});

const open = ref(false);
</script>

<style scoped>
.condition-value {
	display: flex;
	flex-direction: column;
	align-items: flex-start;
	gap: 3px;
}


.condition-code {
	font-family: ui-monospace, "SF Mono", "Cascadia Code", monospace;
	font-size: 11px;
	color: var(--ql-text-secondary);
	word-break: break-all;
}
</style>
