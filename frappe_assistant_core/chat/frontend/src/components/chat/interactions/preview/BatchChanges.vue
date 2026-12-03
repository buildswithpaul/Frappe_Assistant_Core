<template>
	<ol class="batch-changes" data-test="batch-changes">
		<li v-for="(line, i) in lines" :key="i">
			{{ line.text }}
			<!-- The text a sentence quoted short, whole: what isn't shown can't be approved. -->
			<blockquote v-for="(text, j) in line.full" :key="j" class="batch-full" data-test="batch-full">{{ text }}</blockquote>
		</li>
	</ol>
</template>

<script setup>
// A Docs, Sheets or Slides batch as a numbered list of changes.
import { computed } from "vue";
import { describeRequests } from "./batchRequests";

defineOptions({ name: "BatchChanges" });

const props = defineProps({
	requests: { type: Array, required: true },
});
const lines = computed(() => describeRequests(props.requests));
</script>

<style scoped>
.batch-changes {
	margin: 0;
	padding: 2px 16px 14px 36px;
	/* Tailwind's preflight (SPA and widget) strips list markers: the numbers are the point here. */
	list-style: decimal;
	font-size: 13px;
	line-height: 1.5;
	color: var(--ql-text);
	overflow-wrap: anywhere;
}

.batch-changes li + li {
	margin-top: 4px;
}

.batch-full {
	margin: 4px 0 0;
	padding: 6px 10px;
	max-height: 10rem;
	overflow: auto;
	border-left: 2px solid var(--ql-border-hover);
	background: var(--ql-subtle);
	white-space: pre-wrap;
	color: var(--ql-text);
}

.batch-changes li::marker {
	color: var(--ql-text-secondary);
}
</style>
