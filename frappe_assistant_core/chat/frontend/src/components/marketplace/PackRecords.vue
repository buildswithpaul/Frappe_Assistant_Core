<template>
	<section class="pack-records">
		<h2 class="pack-records__title">{{ __("Records on this site") }}</h2>
		<p class="pack-records__hint">
			{{ __("Marketplace records stay as the pack ships them. Make a local copy to change one.") }}
		</p>
		<ul class="pack-records__list">
			<li v-for="item in items" :key="`${item.doctype}-${item.key}`" class="pack-records__row" data-test="installed-item">
				<div class="pack-records__text">
					<span class="pack-records__name">{{ item.title }}</span>
					<span class="pack-records__kind">{{ __(item.doctype) }}</span>
				</div>
				<span v-if="!item.deletable" class="pack-records__gone">{{ __("No longer on this site") }}</span>
				<Button
					v-else
					size="sm"
					variant="ghost"
					:loading="copying === item.name"
					data-test="make-local-copy"
					@click="emit('copy', item)"
				>
					{{ __("Make a local copy") }}
				</Button>
			</li>
		</ul>
	</section>
</template>

<script setup>
import { Button } from "frappe-ui";
import { __ } from "@/utils/i18n";

defineProps({
	// installed_pack's records; `deletable` marks those still the pack's.
	items: { type: Array, default: () => [] },
	// The record name being copied.
	copying: { type: String, default: "" },
});
const emit = defineEmits(["copy"]);
</script>

<style scoped>
.pack-records {
	display: flex;
	flex-direction: column;
	gap: var(--ql-space-2);
}

.pack-records__title {
	margin: 0;
	font-size: 15px;
	font-weight: 600;
	color: var(--ql-text);
}

.pack-records__hint {
	margin: 0 0 var(--ql-space-1);
	font-size: 13px;
	color: var(--ql-text-secondary);
}

.pack-records__list {
	margin: 0;
	padding: 0;
	list-style: none;
	background: var(--ql-surface);
	border: 1px solid var(--ql-border);
	border-radius: 14px;
}

.pack-records__row {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: var(--ql-space-3);
	padding: var(--ql-space-2) var(--ql-space-2) var(--ql-space-2) var(--ql-space-4);
	min-height: 48px;
}

.pack-records__row + .pack-records__row {
	border-top: 1px solid var(--ql-border);
}

.pack-records__text {
	display: flex;
	flex-direction: column;
	min-width: 0;
}

.pack-records__name {
	font-size: 14px;
	color: var(--ql-text);
	overflow-wrap: anywhere;
}

.pack-records__kind,
.pack-records__gone {
	font-size: 12px;
	color: var(--ql-text-muted);
}

.pack-records__gone {
	padding-right: var(--ql-space-2);
}
</style>
