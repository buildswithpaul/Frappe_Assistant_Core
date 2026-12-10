<template>
	<section class="pack-records">
		<h2 class="pack-records__title">{{ __("On this site") }}</h2>
		<p class="pack-records__hint">
			{{ __("Marketplace records stay as the pack ships them. Make a local copy to change one.") }}
		</p>
		<ul class="pack-records__list">
			<li v-for="item in items" :key="`${item.doctype}-${item.key}`" class="pack-records__row" data-test="installed-item">
				<span class="pack-records__name">{{ item.title }}</span>
				<span class="pack-records__kind">{{ item.doctype }}</span>
				<span v-if="!item.deletable" class="pack-records__kind">{{ __("no longer on this site") }}</span>
				<Button
					v-else
					size="sm"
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
	gap: 8px;
}
.pack-records__title {
	margin: 0;
	font-size: 15px;
	font-weight: 600;
	color: var(--ql-text);
}
.pack-records__hint {
	margin: 0;
	font-size: 12px;
	color: var(--ql-text-muted);
}
.pack-records__list {
	display: flex;
	flex-direction: column;
	gap: 6px;
	margin: 0;
	padding: 0;
	list-style: none;
}
.pack-records__row {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 8px;
	font-size: 13px;
	color: var(--ql-text);
}
.pack-records__name {
	overflow-wrap: anywhere;
}
.pack-records__kind {
	font-size: 11px;
	color: var(--ql-text-muted);
}
</style>
