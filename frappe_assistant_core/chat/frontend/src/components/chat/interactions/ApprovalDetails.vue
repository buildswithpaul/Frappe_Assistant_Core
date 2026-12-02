<template>
	<div v-if="hasContent" class="approval-details">
		<section v-if="liveFields.length" class="goes-live-box">
			<h4 class="goes-live" data-test="goes-live">{{ __("This goes live") }}</h4>
			<div v-if="audience" class="goes-live-audience" data-test="goes-live-audience">
				<span class="goes-live-label">{{ __("Goes live to") }}</span>
				<span v-for="role in audience.roles" :key="role" class="role-chip">{{ role }}</span>
			</div>
			<div v-if="audience?.everyone" class="goes-live-missing" data-test="goes-live-everyone">
				{{ __("All and Guest include every user who can log in.") }}
			</div>
			<div v-if="codeLoading" class="goes-live-note" data-test="goes-live-loading">
				{{ __("Loading the code that goes live…") }}
			</div>
			<div v-else-if="liveEmpty" class="goes-live-note" data-test="goes-live-empty">{{ __("(empty)") }}</div>
			<div v-if="liveMissing" class="goes-live-missing" data-test="goes-live-missing">
				{{ __("Couldn't load the code that goes live. Check it in Desk before approving.") }}
			</div>
		</section>
		<div v-if="visibleRows.length" class="approval-table">
			<template v-for="[key, value] in visibleRows" :key="key">
				<span class="field-key">{{ formatKey(key) }}</span>
				<span
					class="field-value"
					:class="{
						'value-num': !isCondition(key) && isMonoValue(key, value),
						'value-money': !isCondition(key) && isMoneyKey(key),
					}"
				>
					<ConditionValue v-if="isCondition(key)" :expression="value" />
					<LongValue v-else-if="isLongValue(value)" :value="value" />
					<template v-else>{{ displayValue(key, value) }}</template>
				</span>
			</template>
			<template v-if="fieldSplit.overflowCount > 0 && !expanded">
				<span class="field-more">{{ __("+ {0} more", [fieldSplit.overflowCount]) }}</span>
				<button
					type="button"
					class="field-toggle"
					:aria-expanded="String(showAllFields)"
					@click="showAllFields = !showAllFields"
				>
					{{ showAllFields ? __("Show fewer fields") : __("Show all fields") }}
				</button>
			</template>
		</div>
		<div v-if="codeRows.length || storedLiveRows.length" class="code-stack">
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
				:label="formatKey(key)"
				:code="value"
				:language="codeLanguage(key, doctype, flat)"
			/>
		</div>
		<div v-for="[key, lines] in listRows" :key="key" class="value-list">
			<div v-if="tableReplacement(block.tool_name, lines)" class="table-replaced">
				{{ formatKey(key) }}: {{ tableReplacement(block.tool_name, lines) }}
			</div>
			<span class="field-key">{{ formatKey(key) }}</span>
			<ul class="value-lines">
				<li v-for="(line, i) in lines" :key="i">{{ line }}</li>
			</ul>
		</div>
		<div v-for="[key] in clearedTables" :key="`cleared-${key}`" class="table-replaced">
			{{ formatKey(key) }}: {{ tableReplacement(block.tool_name, []) }}
		</div>
		<div v-if="rawEdits.length" class="raw-edits" data-test="raw-edits">
			<p v-if="appliedEdits.error" class="goes-live-missing" data-test="edits-notice">
				{{ __("These edits could not be applied to the stored text, so they are shown as sent.") }}
			</p>
			<template v-for="(edit, i) in rawEdits" :key="i">
				<CodePreview :label="`${formatKey(edit.field)}: ${__('find')}`" :code="edit.find" :language="codeLanguage(edit.field, doctype, flat)" />
				<CodePreview :label="`${formatKey(edit.field)}: ${__('replace')}`" :code="edit.replace" :language="codeLanguage(edit.field, doctype, flat)" />
			</template>
		</div>
		<template v-for="[key, rows] in tableRows" :key="key">
			<div v-if="tableReplacement(block.tool_name, rows)" class="table-replaced">
				{{ formatKey(key) }}: {{ tableReplacement(block.tool_name, rows) }}
			</div>
			<div v-else-if="tablePatchNote(block.tool_name, rows)" class="table-kept">
				{{ formatKey(key) }}: {{ tablePatchNote(block.tool_name, rows) }}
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
import { computed, ref, watch } from "vue";
import { __ } from "@/utils/i18n";
import ApprovalNotes from "./ApprovalNotes.vue";
import ChildTable from "./ChildTable.vue";
import OpeningCode from "./OpeningCode.vue";
import ConditionValue from "./ConditionValue.vue";
import CodePreview from "./CodePreview.vue";
import LongValue from "./LongValue.vue";
import { baseToolName } from "@/utils/toolNames";
import { headlineKeys } from "./approvalHeadline";
import { describeCondition } from "./conditions";
import { goesLiveAudience, goesLiveFields, renameKeys, writesCondition } from "./customisation";
import { applyEdits, unappliedEdits } from "./edits";
import { useCurrentCode } from "./useCurrentCode";
import {
	displayValue,
	flattenInput,
	formatKey,
	isMonoValue,
	isMoneyKey,
	isCodeField,
	isChildTable,
	isTextList,
	tableReplacement,
	tablePatchNote,
	isLongValue,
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

// A rename the tool will not make is a notice (ApprovalNotes), never a changed field.
const writtenFlat = computed(() => {
	if (!props.block.input) return {};
	const hidden = renameKeys(props.block.tool_name, props.block.input);
	return Object.fromEntries(
		Object.entries(flattenInput(props.block.input)).filter(([key]) => !hidden.includes(key)),
	);
});
// Edits to code fields apply to the stored text once it has loaded; the card then shows and diffs
// the result as if it had been written whole. Edits to other fields, or that do not apply, show raw.
const edits = computed(() => (Array.isArray(props.block.input?.edits) ? props.block.input.edits : []));
const codeEdits = computed(() => edits.value.filter((e) => isCodeField(e?.field, writtenFlat.value.doctype, writtenFlat.value)));
const appliedEdits = computed(() =>
	currentCode.value === null ? { values: {}, error: null, failedFields: [] } : applyEdits(currentCode.value, codeEdits.value),
);
const flat = computed(() => ({ ...writtenFlat.value, ...appliedEdits.value.values }));
const rawEdits = computed(() => unappliedEdits(edits.value, appliedEdits.value.values));
const hasContent = computed(() => Object.keys(flat.value).length > 0 || liveFields.value.length > 0);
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
const rowLanguage = (key) =>
	toolCodeLanguage(props.block.tool_name, key) || codeLanguage(key, doctype.value, flat.value);
// Every line of a list in sight, not "2 items" behind "+ more": the user approves them (#34547)
const listRows = computed(() => Object.entries(flat.value).filter(([, v]) => isTextList(v)));
// An update given [] deletes every row of that table: said in red, always in sight, not "—" (#34540)
const clearedTables = computed(() =>
	Object.entries(flat.value).filter(([, v]) => Array.isArray(v) && v.length === 0 && tableReplacement(props.block.tool_name, v)),
);
// Code in child rows (a transition's condition, a field's eval: condition) shows in full below its
// table, diffed against the stored row on an update, and not in the table.
const rowCode = computed(() => rowCodeCells(doctype.value, flat.value, currentCode.value));
const tableRows = computed(() =>
	Object.entries(flat.value)
		.filter(([, v]) => isChildTable(v))
		.map(([key, rows]) => [key, rowsWithoutCode(doctype.value, key, rows, rowCode.value)]),
);

// An eval: condition keeps its plain reading beside the field name, above the code itself.
function codeLabel(key, value) {
	return isEvalExpression(value) ? `${formatKey(key)}: ${describeCondition(value)}` : formatKey(key);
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
				!isTextList(v) &&
				!clearedTables.value.some(([ck]) => ck === k) &&
				!shownInTitle.value.includes(k) &&
				(keepsBlanks.value || !isBlank(v)),
		),
	),
);

const fieldSplit = computed(() => splitDetailFields(plainFields.value, 4));
const visibleRows = computed(() =>
	showAllFields.value ? [...fieldSplit.value.primary, ...fieldSplit.value.overflow] : fieldSplit.value.primary,
);

// Switching code on runs what is stored, so the card shows it, not just "Enabled 1".
const liveFields = computed(() => goesLiveFields(props.block.tool_name, props.block.input));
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
.approval-details {
	display: flex;
	flex-direction: column;
	gap: 12px;
	padding: 0 16px 12px;
	font-size: 13px;
}

.goes-live-box {
	display: flex;
	flex-direction: column;
	gap: 6px;
	padding: 10px 12px;
	border-radius: var(--ql-radius-md, 8px);
	background: var(--ql-gold-soft);
}

.goes-live {
	margin: 0;
	font-size: 13px;
	font-weight: 600;
	color: var(--ql-text);
}

.goes-live-audience {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 6px;
	margin: 0;
}

.goes-live-label {
	color: var(--ql-text-secondary);
	margin-right: 2px;
}

.role-chip {
	padding: 2px 8px;
	border-radius: 999px;
	background: var(--ql-surface);
	border: 1px solid var(--ql-border-hover);
	font-size: 12px;
	font-weight: 500;
	color: var(--ql-text);
}

.goes-live-note {
	margin: 0;
	color: var(--ql-text-secondary);
}

.goes-live-missing {
	margin: 0;
	color: var(--ql-danger);
}

.table-kept {
	margin: 4px 0;
	font-size: 12px;
	color: var(--ql-text-muted);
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

.field-key {
	color: var(--ql-text-muted);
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

.field-more {
	color: var(--ql-text-muted);
	align-self: start;
}

.field-toggle {
	justify-self: start;
	background: transparent;
	border: none;
	padding: 0;
	font: inherit;
	color: var(--ql-accent);
	cursor: pointer;
}

.field-toggle:hover {
	color: var(--ql-accent-hover);
}

.field-toggle:focus-visible {
	outline: 2px solid var(--ql-accent);
	outline-offset: 2px;
	border-radius: 4px;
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

	.field-value {
		margin-bottom: 6px;
	}
}
</style>
