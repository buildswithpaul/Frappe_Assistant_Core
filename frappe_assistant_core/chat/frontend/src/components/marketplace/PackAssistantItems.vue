<template>
	<ul class="pack-items">
		<li v-for="item in items" :key="`${item.kind}:${item.key}`" class="pack-items__row">
			<div class="pack-items__text">
				<span class="pack-items__name">
					{{ item.title }}
					<span class="pack-items__kind" data-test="item-kind">{{ kindLabel(item.kind) }}</span>
				</span>
				<span v-if="item.description" class="pack-items__desc">{{ item.description }}</span>
			</div>
			<a
				v-if="item.source_url"
				class="pack-items__link"
				:href="item.source_url"
				target="_blank"
				rel="noopener noreferrer"
				data-test="source-link"
			>
				{{ __("View file") }}<span class="lucide-arrow-up-right" aria-hidden="true" />
			</a>
		</li>
	</ul>
</template>

<script setup>
import { __ } from "@/utils/i18n";

// A pack's skills and prompts in one list: to the admin they are all things the assistant gains.
defineProps({
	items: { type: Array, required: true },
});

const KIND_LABELS = { skills: "Skill", prompts: "Prompt" };
const kindLabel = (kind) => __(KIND_LABELS[kind] || kind);
</script>

<style scoped>
.pack-items {
	margin: 0;
	padding: 0;
	list-style: none;
	background: var(--ql-surface);
	border: 1px solid var(--ql-border);
	border-radius: 14px;
}

.pack-items__row {
	display: flex;
	align-items: flex-start;
	justify-content: space-between;
	gap: var(--ql-space-4);
	padding: var(--ql-space-3) var(--ql-space-4);
}

.pack-items__row + .pack-items__row {
	border-top: 1px solid var(--ql-border);
}

.pack-items__text {
	display: flex;
	flex-direction: column;
	gap: 2px;
	min-width: 0;
}

.pack-items__name {
	display: flex;
	flex-wrap: wrap;
	align-items: baseline;
	gap: var(--ql-space-2);
	font-size: 14px;
	font-weight: 500;
	color: var(--ql-text);
}

.pack-items__kind {
	padding: 0 6px;
	font-size: 11px;
	font-weight: 500;
	line-height: 18px;
	color: var(--ql-text-secondary);
	background: var(--ql-subtle);
	border-radius: 4px;
}

.pack-items__desc {
	max-width: 75ch;
	font-size: 13px;
	line-height: 1.45;
	color: var(--ql-text-secondary);
}

.pack-items__link {
	display: inline-flex;
	flex: none;
	align-items: center;
	gap: 2px;
	font-size: 12px;
	color: var(--ql-accent);
	text-decoration: none;
	white-space: nowrap;
	border-radius: 4px;
}

.pack-items__link:hover {
	text-decoration: underline;
	text-underline-offset: 2px;
}

.pack-items__link:focus-visible {
	outline: 2px solid var(--ql-accent);
	outline-offset: 2px;
}
</style>
