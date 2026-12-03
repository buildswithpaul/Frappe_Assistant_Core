<template>
	<div v-if="hasContent" class="approval-details">
		<GoesLiveBox
			v-if="liveFields.length || switchesOnRemote"
			:remote-app="switchesOnRemote ? remoteAppName : ''"
			:audience="audience"
			:loading="codeLoading"
			:empty="liveEmpty"
			:missing="liveMissing"
		/>
		<div v-if="visibleRows.length || (fieldSplit.overflowCount > 0 && !expanded)" class="approval-table">
			<DetailField
				v-for="[key, value] in visibleRows"
				:key="key"
				:field-key="key"
				:value="value"
				:condition="isCondition(key)"
				:app="isApp"
			/>
			<template v-if="fieldSplit.overflowCount > 0 && !expanded">
				<span v-if="!showAllFields" class="field-more" data-test="field-more">
					{{ __("+ {0} more", [fieldSplit.overflowCount]) }}
				</span>
				<Button
					data-test="field-toggle"
					class="field-toggle"
					variant="ghost"
					size="xs"
					:aria-expanded="String(showAllFields)"
					@click="showAllFields = !showAllFields"
				>
					{{ showAllFields ? __("Hide fields") : __("Show all fields") }}
				</Button>
			</template>
		</div>
		<div v-if="codeRows.length || storedLiveRows.length || jsonRows.length" class="code-stack">
			<CodePreview
				v-for="[key, value] in jsonRows"
				:key="`json-${key}`"
				:label="fieldLabel(key)"
				:code="JSON.stringify(value, null, 2)"
				language="json"
			/>
			<CodePreview
				v-for="[key, value] in codeRows"
				:key="key"
				:label="codeLabel(key, value)"
				:code="value"
				:language="rowLanguage(key)"
				:previous="previousCode(key)"
			/>
			<CodePreview
				v-for="[key, value] in storedLiveRows"
				:key="`live-${key}`"
				:label="fieldLabel(key)"
				:code="value"
				:language="codeLanguage(key, doctype, flat)"
			/>
		</div>
		<div v-for="[key, lines] in listRows" :key="key" class="value-list">
			<div v-if="tableReplacement(block.tool_name, lines)" class="table-replaced">
				{{ fieldLabel(key) }}: {{ tableReplacement(block.tool_name, lines) }}
			</div>
			<span class="field-key">{{ fieldLabel(key) }}</span>
			<ul class="value-lines">
				<li v-for="(line, i) in lines" :key="i">{{ line }}</li>
			</ul>
		</div>
		<div v-for="[key] in clearedTables" :key="`cleared-${key}`" class="table-replaced">
			{{ fieldLabel(key) }}: {{ tableReplacement(block.tool_name, []) }}
		</div>
		<div v-if="rawEdits.length" class="raw-edits" data-test="raw-edits">
			<p v-if="appliedEdits.error" class="goes-live-missing" data-test="edits-notice">
				{{ __("These edits could not be applied to the stored text, so they are shown as sent.") }}
			</p>
			<template v-for="(edit, i) in rawEdits" :key="i">
				<CodePreview :label="`${fieldLabel(edit.field)}: ${__('find')}`" :code="edit.find" :language="codeLanguage(edit.field, doctype, flat)" />
				<CodePreview :label="`${fieldLabel(edit.field)}: ${__('replace')}`" :code="edit.replace" :language="codeLanguage(edit.field, doctype, flat)" />
			</template>
		</div>
		<template v-for="[key, rows] in tableRows" :key="key">
			<div v-if="tableReplacement(block.tool_name, rows)" class="table-replaced">
				{{ fieldLabel(key) }}: {{ tableReplacement(block.tool_name, rows) }}
			</div>
			<div v-else-if="tablePatchNote(block.tool_name, rows)" class="table-kept">
				{{ fieldLabel(key) }}: {{ tablePatchNote(block.tool_name, rows) }}
			</div>
			<ChildTable :label="key" :rows="rows" />
		</template>
		<div v-if="rowCode.length" class="code-stack">
			<CodePreview
				v-for="cell in rowCode"
				:key="cell.key"
				:label="cell.label"
				:code="cell.code"
				:language="cell.language"
				:previous="cell.previous"
			/>
		</div>
		<OpeningCode :block="block" @blocking="openingLoading = $event" />
		<ApprovalNotes :block="block" />
	</div>
</template>

<script setup>
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { __ } from "@/utils/i18n";
import { Button } from "@/ui/fui";
import { fieldLabel } from "@/utils/toolLabel";
import ApprovalNotes from "./ApprovalNotes.vue";
import ChildTable from "./ChildTable.vue";
import OpeningCode from "./OpeningCode.vue";
import CodePreview from "./CodePreview.vue";
import GoesLiveBox from "./GoesLiveBox.vue";
import DetailField from "./DetailField.vue";
import { baseToolName, reasonField } from "@/utils/toolNames";
import { headlineKeys } from "./approvalHeadline";
import { describeCondition } from "./conditions";
import { goesLiveAudience, goesLiveFields, renameKeys, writesCondition } from "./customisation";
import { applyEdits, unappliedEdits } from "./edits";
import { isNestedValue, orderAppFields } from "./detailFields";
import { useCurrentCode } from "./useCurrentCode";
import {
	flattenInput,
	isCodeField,
	isChildTable,
	isTextList,
	tableReplacement,
	tablePatchNote,
	isEvalExpression,
	codeLanguage,
	toolCodeLanguage,
	splitDetailFields,
} from "./helpers";
import { rowCodeCells, rowsWithoutCode } from "./rowCode";

const props = defineProps({
	block: { type: Object, required: true },
	// Opened from a preview's "Show all fields": every field at once, with no second toggle.
	expanded: { type: Boolean, default: false },
});
// True while the code that goes live is loading: the card must not be approved unseen.
const emit = defineEmits(["blocking"]);

const showAllFields = ref(props.expanded);
const {
	current: currentCode,
	failed: currentCodeFailed,
	loading: codeLoading,
} = useCurrentCode(() => props.block);
// Code a write puts live by opening a dormant DocType (OpeningCode) blocks the same way.
const openingLoading = ref(false);
watch(() => codeLoading.value || openingLoading.value, (loading) => emit("blocking", loading), { immediate: true });
// A parent that unmounts this card (a preview's "Hide fields") must not leave Approve disabled.
onBeforeUnmount(() => emit("blocking", false));

// A connected app's tool (AR sends app_tool): its fields read as a form, required ones first. FAC's
// own doctype tools keep their headline and field logic.
const isApp = computed(() => Boolean(reasonField(props.block, "app_tool")));

// A rename the tool will not make is a notice (ApprovalNotes), never a changed field. A connected
// app's call shows as sent: flattenInput's FAC rules (merging `data`, dropping an object or
// `edits`) would hide part of what the app receives.
const writtenFlat = computed(() => {
	if (!props.block.input) return {};
	if (isApp.value) return { ...props.block.input };
	const hidden = renameKeys(props.block.tool_name, props.block.input);
	return Object.fromEntries(
		Object.entries(flattenInput(props.block.input)).filter(([key]) => !hidden.includes(key)),
	);
});
// Edits to code fields apply to the stored text once it has loaded; the card then shows and diffs
// the result as if it had been written whole. Edits to other fields, or that do not apply, show raw.
const edits = computed(() => (!isApp.value && Array.isArray(props.block.input?.edits) ? props.block.input.edits : []));
const codeEdits = computed(() => edits.value.filter((e) => isCodeField(e?.field, writtenFlat.value.doctype, writtenFlat.value)));
const appliedEdits = computed(() =>
	currentCode.value === null ? { values: {}, error: null, failedFields: [] } : applyEdits(currentCode.value, codeEdits.value),
);
const flat = computed(() => ({ ...writtenFlat.value, ...appliedEdits.value.values }));
const rawEdits = computed(() => unappliedEdits(edits.value, appliedEdits.value.values));
const hasContent = computed(() => Object.keys(flat.value).length > 0 || liveFields.value.length > 0 || switchesOnRemote.value);
const doctype = computed(() => flat.value.doctype);
// Code and child tables always show in full; only the plain fields fold behind "Show all fields".
const codeRows = computed(() =>
	Object.entries(flat.value).filter(
		([k, v]) =>
			(isCodeField(k, doctype.value, flat.value) || toolCodeLanguage(props.block.tool_name, k)) &&
			typeof v === "string" &&
			v !== "",
	),
);
// An app's nested value (a Docs batch's requests, a settings object) as formatted JSON: a form row
// would say "3 fields" and a table drops its nested columns, so either would hide what is sent.
const jsonRows = computed(() => (isApp.value ? Object.entries(flat.value).filter(([, v]) => isNestedValue(v)) : []));
const rowLanguage = (key) =>
	toolCodeLanguage(props.block.tool_name, key) || codeLanguage(key, doctype.value, flat.value);
// Every line of a list in sight, not "2 items" behind "+ more": the user approves them (#34547)
// A connected app's lists read inline in the field list instead (see isApp).
const listRows = computed(() => (isApp.value ? [] : Object.entries(flat.value).filter(([, v]) => isTextList(v))));
// An update given [] deletes every row of that table: said in red, always in sight, not "—" (#34540)
const clearedTables = computed(() =>
	Object.entries(flat.value).filter(([, v]) => Array.isArray(v) && v.length === 0 && tableReplacement(props.block.tool_name, v)),
);
// Code in child rows (a transition's condition, a field's eval: condition) shows in full below its
// table, diffed against the stored row on an update, and not in the table.
const rowCode = computed(() => rowCodeCells(doctype.value, flat.value, currentCode.value));
const tableRows = computed(() =>
	Object.entries(flat.value)
		.filter(([, v]) => isChildTable(v) && !(isApp.value && isNestedValue(v)))
		.map(([key, rows]) => [key, rowsWithoutCode(doctype.value, key, rows, rowCode.value)]),
);

// An eval: condition keeps its plain reading beside the field name, above the code itself.
function codeLabel(key, value) {
	return isEvalExpression(value) ? `${fieldLabel(key)}: ${describeCondition(value)}` : fieldLabel(key);
}
// The title already names the record and its doctype, so the field list starts at what changes.
const shownInTitle = computed(() => headlineKeys(props.block));
// A blank value is a change only on an update (it clears the field); elsewhere it is noise.
const keepsBlanks = computed(() => baseToolName(props.block.tool_name) === "update_document");
const isBlank = (v) => v === null || v === undefined || v === "";
const plainFields = computed(() =>
	Object.fromEntries(
		Object.entries(flat.value).filter(
			([k, v]) =>
				!codeRows.value.some(([ck]) => ck === k) &&
				!isChildTable(v) &&
				!(isApp.value && isNestedValue(v)) &&
				(isApp.value || !isTextList(v)) &&
				!clearedTables.value.some(([ck]) => ck === k) &&
				!shownInTitle.value.includes(k) &&
				(isApp.value || keepsBlanks.value || !isBlank(v)),
		),
	),
);

// An app's empty and default values wait behind "Show all fields"; elsewhere blanks are dropped above.
const fieldSplit = computed(() =>
	isApp.value
		? orderAppFields(plainFields.value, reasonField(props.block, "required") ?? [])
		: splitDetailFields(plainFields.value, 4),
);
const visibleRows = computed(() =>
	showAllFields.value ? [...fieldSplit.value.primary, ...fieldSplit.value.overflow] : fieldSplit.value.primary,
);

// Switching code on runs what is stored, so the card shows it, not just "Enabled 1".
// A connected app's own code is stored there: this site can't fetch it, and the box only says so.
const switchesOn = computed(() => goesLiveFields(props.block.tool_name, props.block.input));
const switchesOnRemote = computed(() => isApp.value && switchesOn.value.length > 0);
const remoteAppName = computed(() => reasonField(props.block, "app") || __("that app"));
const liveFields = computed(() => (isApp.value ? [] : switchesOn.value));
// A go-live field the update also writes shows its new value (diff or table row) instead.
const unchangedLiveFields = computed(() => liveFields.value.filter((key) => !(key in flat.value)));
const storedLiveRows = computed(() =>
	unchangedLiveFields.value
		.map((key) => [key, currentCode.value?.[key]])
		.filter(([, stored]) => typeof stored === "string" && stored !== ""),
);
// A FAC Page's stored roles; an update that sets roles shows them as a changed child table.
const audience = computed(() =>
	unchangedLiveFields.value.includes("roles") ? goesLiveAudience(currentCode.value?.roles) : null,
);
// roles is an audience, not code: an empty list must not hide "(empty)" for empty code.
const unchangedLiveCode = computed(() => unchangedLiveFields.value.filter((key) => key !== "roles"));
const liveEmpty = computed(
	() =>
		currentCode.value !== null &&
		unchangedLiveCode.value.length > 0 &&
		unchangedLiveCode.value.every((key) => currentCode.value[key] === ""),
);
const liveMissing = computed(
	() =>
		currentCodeFailed.value ||
		(currentCode.value !== null && unchangedLiveFields.value.some((key) => currentCode.value[key] === undefined)),
);

// A condition expression is read as a sentence; the raw text stays behind a toggle.
const isCondition = (key) => writesCondition(props.block.tool_name, props.block.input, key);

function previousCode(key) {
	const stored = currentCode.value?.[key];
	if (currentCode.value === null || stored === undefined) return null;
	return typeof stored === "string" ? stored : "";
}
</script>

<style scoped>
/* Nothing in it (every field is in the title, nothing to expand): no empty band above the footer. */
.approval-details:not(:has(> *)) {
	display: none;
}

.approval-details {
	display: flex;
	flex-direction: column;
	gap: 12px;
	padding: 0 16px 12px;
	font-size: 13px;
}

.table-kept {
	margin: 4px 0;
	font-size: 12px;
	color: var(--ql-text-secondary);
}
.table-replaced {
	margin: 6px 0 0;
	color: var(--ql-danger);
	font-weight: 600;
}

.value-list {
	grid-column: 1 / -1;
	padding: 6px 0 0;
}

.value-lines {
	margin: 4px 0 0;
	padding-left: 18px;
	font-size: 12px;
	color: var(--ql-text);
}

.approval-table {
	display: grid;
	grid-template-columns: minmax(96px, max-content) 1fr;
	gap: 6px 16px;
}

.field-more {
	color: var(--ql-text-secondary);
	align-self: start;
}

.field-toggle {
	justify-self: start;
}

.raw-edits {
	display: flex;
	flex-direction: column;
	gap: 8px;
}

.code-stack {
	display: flex;
	flex-direction: column;
	gap: 8px;
}

@container (max-width: 380px) {
	.approval-table {
		grid-template-columns: 1fr;
		gap: 2px;
	}

}
</style>
