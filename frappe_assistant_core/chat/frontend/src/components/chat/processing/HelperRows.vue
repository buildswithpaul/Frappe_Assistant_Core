<template>
	<ul class="helper-rows">
		<li v-for="row in rows" :key="row.id" class="helper-row">
			<!-- A button only where there is something to open. -->
			<component
				:is="row.findings ? 'button' : 'div'"
				class="helper-line"
				:type="row.findings ? 'button' : undefined"
				:aria-expanded="row.findings ? opened.has(row.id) : undefined"
				@click="row.findings && toggle(row.id)"
			>
				<StatusChip :status="chipStatus(row.status)" :label="statusWord(row.status)" :spinning="streaming" />
				<span class="helper-title">{{ row.title }}</span>
				<span v-if="timeTaken(row)" class="helper-time">{{ timeTaken(row) }}</span>
				<svg
					v-if="row.findings"
					class="helper-chevron"
					:class="{ 'chevron-open': opened.has(row.id) }"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					aria-hidden="true"
				>
					<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7" />
				</svg>
			</component>
			<div v-if="row.status === 'running'" class="helper-note">
				<ShimmerText :active="streaming">{{ activity[row.taskId] || __("Working…") }}</ShimmerText>
			</div>
			<div v-else-if="stillNote(row)" class="helper-note">{{ stillNote(row) }}</div>
			<div
				v-if="row.findings && opened.has(row.id)"
				class="helper-findings"
				v-html="renderFindingsMarkdown(row.findings)"
			></div>
		</li>
	</ul>
</template>

<script setup>
// One row for each helper of the card's delegated work, as helperRows reads them.
import { ref } from "vue";
import { renderFindingsMarkdown } from "@/utils/markdown.js";
import { __ } from "@/utils/i18n";
import ShimmerText from "./ShimmerText.vue";
import StatusChip from "./StatusChip.vue";

defineProps({
	rows: { type: Array, required: true },
	// Latest live label per running task id.
	activity: { type: Object, default: () => ({}) },
	// False while the turn waits on the person, or has ended: nothing moves.
	streaming: { type: Boolean, default: false },
});

// Rows are rebuilt as the work moves on, so what is open is kept by row id.
const opened = ref(new Set());

function toggle(id) {
	if (!opened.value.delete(id)) opened.value.add(id);
}

const CHIPS = {
	queued: "queued",
	running: "running",
	done: "success",
	failed: "error",
	skipped: "declined",
	notrun: "stopped",
	stopped: "stopped",
	unknown: "unknown",
};

const chipStatus = (status) => CHIPS[status] ?? "unknown";

function statusWord(status) {
	if (status === "queued") return __("Queued");
	if (status === "running") return __("Running");
	if (status === "done") return __("Done");
	if (status === "failed") return __("Failed");
	if (status === "skipped") return __("Skipped");
	if (status === "notrun") return __("Not run");
	if (status === "stopped") return __("Stopped");
	return __("Outcome unknown");
}

// The second line of a row nothing is happening on, or "" for none.
function stillNote(row) {
	if (row.status === "queued") return __("Waiting to start");
	if (row.status === "failed") return row.note || __("Failed");
	if (row.status === "skipped") return row.note || __("Skipped");
	if (row.status === "notrun") return __("Not run");
	if (row.status === "stopped") return __("Stopped");
	return "";
}

function timeTaken(row) {
	if (row.status !== "done" || row.durationMs == null) return "";
	return __("{0}s", [Math.max(1, Math.round(row.durationMs / 1000))]);
}
</script>

<style scoped>
.helper-rows {
	display: flex;
	flex-direction: column;
	gap: 7px;
	margin: 0;
	padding: 0;
	list-style: none;
}

.helper-row {
	min-width: 0;
}

.helper-line {
	display: flex;
	align-items: flex-start;
	gap: 7px;
	width: 100%;
	padding: 0;
	background: transparent;
	border: none;
	font-family: inherit;
	text-align: left;
	color: var(--ql-text);
}

/* A taller target to tap: half the row gap each side, so neighbouring targets touch without
   overlapping. The margin takes it back, so an openable row sits where any other does. */
.helper-line:is(button) {
	margin: -3.5px 0;
	padding: 3.5px 0;
	cursor: pointer;
}

/* The icons sit on the title's first line. */
.helper-line .status-chip {
	margin-top: 2px;
}

.helper-title {
	flex: 1;
	min-width: 0;
	overflow-wrap: anywhere;
	font-size: 13px;
	font-weight: 600;
	line-height: 1.35;
}

.helper-time {
	flex-shrink: 0;
	font-size: 11px;
	font-variant-numeric: tabular-nums;
	line-height: 1.6;
	white-space: nowrap;
	color: var(--ql-text-muted);
}

.helper-chevron {
	flex-shrink: 0;
	width: 11px;
	height: 11px;
	margin-top: 3px;
	color: var(--ql-text-muted);
	opacity: 0.6;
	transition: transform 0.2s ease;
}

.helper-chevron.chevron-open {
	transform: rotate(90deg);
}

/* Indented to start under the title. */
.helper-note,
.helper-findings {
	margin: 2px 0 0 21px;
	overflow-wrap: anywhere;
	font-size: 12px;
	line-height: 1.45;
	color: var(--ql-text-muted);
}

/* A still label keeps the line's own colour. */
.shimmer-text:not(.is-active) {
	color: inherit;
}

.helper-findings {
	max-height: 240px;
	overflow: auto;
	margin-top: 4px;
	padding: 8px 10px;
	border: 1px solid var(--ql-border);
	border-radius: 0.5rem;
	color: var(--ql-text-secondary);
}

/* What the helper wrote, sized to the box rather than to the message body. */
.helper-findings :deep(p),
.helper-findings :deep(ul),
.helper-findings :deep(ol),
.helper-findings :deep(pre),
.helper-findings :deep(.md-table-scroll) {
	margin: 0 0 6px;
	font-size: inherit;
}

/* Code looks as it does in the reply: the token colours are made for a dark box. */
.helper-findings :deep(pre) {
	padding: 8px 10px;
	background-color: #1e293b;
	border-radius: 0.375rem;
	color: #e2e8f0;
	/* A dark scrollbar too, where it takes its own space. */
	color-scheme: dark;
}

.helper-findings :deep(> :last-child) {
	margin-bottom: 0;
}

/* Outranks the chat turn's paragraph rule (MessageBubble), which sizes every <p> as body text. */
.helper-rows .helper-row .helper-findings :deep(p) {
	font-size: inherit;
	line-height: inherit;
	color: inherit;
}

.helper-findings :deep(h1),
.helper-findings :deep(h2),
.helper-findings :deep(h3),
.helper-findings :deep(h4) {
	margin: 0 0 4px;
	font-size: inherit;
	font-weight: 600;
	color: var(--ql-text);
}

.helper-findings :deep(ul) {
	padding-left: 1.25rem;
	list-style: disc;
}

.helper-findings :deep(ol) {
	padding-left: 1.25rem;
	list-style: decimal;
}

.helper-findings :deep(a) {
	color: var(--ql-accent);
	text-decoration: underline;
}

/* Wide content scrolls inside the box; it never widens the card. */
.helper-findings :deep(pre),
.helper-findings :deep(.md-table-scroll) {
	max-width: 100%;
	overflow-x: auto;
}

.helper-findings :deep(table) {
	border-collapse: collapse;
}

/* Columns keep their words whole and the table scrolls: breaking anywhere would squeeze them to
   one letter a line. */
.helper-findings :deep(th),
.helper-findings :deep(td) {
	padding: 3px 8px;
	border: 1px solid var(--ql-border);
	overflow-wrap: normal;
	text-align: left;
}

/* A column's own alignment wins over the line above, which the bare attribute cannot do. */
.helper-findings :deep([align="center"]) {
	text-align: center;
}

.helper-findings :deep([align="right"]) {
	text-align: right;
}

.helper-findings :deep(.md-nowrap) {
	white-space: nowrap;
}
</style>
