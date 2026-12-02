<template>
	<span class="field-key">{{ fieldLabel(fieldKey) }}</span>
	<span
		class="field-value"
		:class="{
			'value-num': !condition && isMonoValue(fieldKey, value),
			'value-money': !condition && isMoneyKey(fieldKey),
		}"
	>
		<ConditionValue v-if="condition" :expression="value" />
		<!-- Markup is shown rendered and sanitised, in a bounded box, never as page HTML -->
		<span v-else-if="rendered" class="field-html" data-test="field-html" v-html="rendered"></span>
		<LongValue v-else-if="isLongValue(value)" :value="value" />
		<template v-else>{{ listText ?? displayValue(fieldKey, value) }}</template>
	</span>
</template>

<script setup>
// One row of an approval card's field list: its label and its value, read the way a form shows it.
import { computed } from "vue";
import { fieldLabel } from "@/utils/toolLabel";
import { htmlPreview } from "@/utils/htmlPreview";
import ConditionValue from "./ConditionValue.vue";
import LongValue from "./LongValue.vue";
import { inlineList, looksLikeHtml } from "./detailFields";
import { displayValue, isLongValue, isMoneyKey, isMonoValue } from "./helpers";

const props = defineProps({
	fieldKey: { type: String, required: true },
	value: { type: null, default: null },
	// A condition expression is read as a sentence, with its raw text behind a toggle.
	condition: { type: Boolean, default: false },
	// A connected app's field: lists read inline and markup renders (a FAC doctype shows both as sent).
	app: { type: Boolean, default: false },
});

const rendered = computed(() => (props.app && looksLikeHtml(props.value) ? htmlPreview(props.value) : ""));
const listText = computed(() => (props.app ? inlineList(props.value) : null));
</script>

<style scoped>
.field-key {
	color: var(--ql-text-secondary);
}

.field-value {
	color: var(--ql-text);
	font-weight: 500;
	overflow-wrap: anywhere;
}

/* Figures align on the digit without switching typeface. */
.value-num {
	font-variant-numeric: tabular-nums;
}

/* Gold reserved for money (spec §2.1) */
.value-money {
	color: var(--ql-gold);
}

.field-html {
	display: block;
	max-height: 12rem;
	overflow: auto;
	font-weight: 400;
}

@container (max-width: 380px) {
	.field-value {
		margin-bottom: 6px;
	}
}
</style>
