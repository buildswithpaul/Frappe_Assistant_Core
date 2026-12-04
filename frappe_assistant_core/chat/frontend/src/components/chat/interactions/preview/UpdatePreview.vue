<template>
	<div class="update-preview" data-test="update-preview">
		<div v-for="row in rows" :key="row.field" class="change-row" data-test="change-row">
			<span class="change-label">{{ row.label }}</span>
			<span class="change-values">
				<template v-if="!row.unchanged && !row.fact">
					<span v-if="row.before !== null" class="change-before">
						<LongValue v-if="isLongValue(row.before)" :value="row.before" />
						<template v-else>{{ row.before }}</template>
					</span>
					<span class="change-arrow" aria-hidden="true">→</span>
				</template>
				<span class="change-after">
					<LongValue v-if="isLongValue(row.after)" :value="row.after" />
					<template v-else>{{ row.after }}</template>
				</span>
				<span v-if="row.unchanged" class="change-same">{{ __("already set") }}</span>
			</span>
		</div>
	</div>
</template>

<script setup>
// Each field an update changes: its value now → the value it gets, from changeRows(). Without the
// value now (the record could not be read) a row reads "field → new value". An app presenter's fact
// row ("Calendar  Your main calendar") has no arrow.
import { __ } from "@/utils/i18n";
import LongValue from "../LongValue.vue";
import { isLongValue } from "../helpers";

defineOptions({ name: "UpdatePreview" });

defineProps({
	// `[{field, label, before, after, unchanged, fact}]`; `before` is null when unknown.
	rows: { type: Array, required: true },
});
</script>

<style scoped>
.update-preview {
	display: grid;
	grid-template-columns: minmax(96px, max-content) 1fr;
	gap: 8px 16px;
	padding: 2px 16px 14px;
	font-size: 13px;
	line-height: 1.45;
}

.change-row {
	display: contents;
}

.change-label {
	color: var(--ql-text-secondary);
}

.change-values {
	display: flex;
	flex-wrap: wrap;
	align-items: baseline;
	gap: 4px 8px;
	min-width: 0;
	overflow-wrap: anywhere;
}

.change-before {
	color: var(--ql-text-secondary);
	text-decoration: line-through;
	text-decoration-color: color-mix(in srgb, var(--ql-text-secondary) 60%, transparent);
}

.change-arrow {
	color: var(--ql-text-secondary);
}

.change-after {
	font-weight: 600;
	color: var(--ql-text);
}

.change-same {
	font-size: 12px;
	color: var(--ql-text-secondary);
}

@container (max-width: 380px) {
	.update-preview {
		grid-template-columns: 1fr;
		gap: 2px;
	}

	.change-values {
		margin-bottom: 6px;
	}
}
</style>
