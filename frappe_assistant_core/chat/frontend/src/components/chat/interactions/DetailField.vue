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
		<template v-else-if="rendered.html">
			<!-- eslint-disable-next-line vue/no-v-html -- renderMessageBody: links revealed, then htmlPreview's allowlist -->
			<span class="field-html" data-test="field-html" v-html="rendered.html"></span>
			<span v-if="hiddenNote" class="field-hidden" data-test="field-hidden">{{ hiddenNote }}</span>
		</template>
		<LongValue v-else-if="isLongValue(value)" :value="value" />
		<template v-else>{{ listText ?? displayValue(fieldKey, value) }}</template>
	</span>
</template>

<script setup>
// One row of an approval card's field list: its label and its value, read the way a form shows it.
import { computed } from "vue";
import { __ } from "@/utils/i18n";
import { fieldLabel } from "@/utils/toolLabel";
import { renderMessageBody } from "@/utils/messageTools";
import ConditionValue from "./ConditionValue.vue";
import LongValue from "./LongValue.vue";
import { inlineList, looksLikeHtml } from "./detailFields";
import { displayValue, isLongValue, isMoneyKey, isMonoValue } from "./helpers";

const props = defineProps({
	fieldKey: { type: String, required: true },
	value: { type: null, default: null },
	// A condition expression is read as a sentence, with its raw text behind a toggle.
	condition: { type: Boolean, default: false },
	// A connected app's field: lists read inline (a FAC doctype shows them as sent).
	app: { type: Boolean, default: false },
});

// Markup is detected from the value, not from AR's app keys (an older AR sends none). The same
// pipeline as an email body (MessagePreview): links show their address, and what the allowlist
// drops is said, since the value is sent as written.
const rendered = computed(() =>
	looksLikeHtml(props.value) ? renderMessageBody(props.value) : { html: "", hiddenCount: 0 },
);
const hiddenNote = computed(() => {
	const count = rendered.value.hiddenCount;
	if (!count) return "";
	return count === 1
		? __("1 part of this value is not shown here but will be sent.")
		: __("{0} parts of this value are not shown here but will be sent.", [count]);
});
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

.field-hidden {
	display: block;
	margin-top: 4px;
	font-size: 12px;
	font-weight: 400;
	color: var(--ql-text-secondary);
}

@container (max-width: 380px) {
	.field-value {
		margin-bottom: 6px;
	}
}
</style>
