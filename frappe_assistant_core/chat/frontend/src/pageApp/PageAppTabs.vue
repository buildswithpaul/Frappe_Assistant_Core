<template>
	<div class="page-app-tabs" role="tablist" :aria-label="__('Pages')">
		<button
			v-for="(page, index) in pages"
			:key="page.name"
			type="button"
			role="tab"
			class="page-app-tab"
			data-test="page-app-tab"
			:aria-selected="index === active ? 'true' : 'false'"
			:tabindex="index === active ? 0 : -1"
			@click="emit('select', index)"
		>
			{{ page.title }}
		</button>
	</div>
</template>

<script setup>
import { __ } from "@/utils/i18n";

// A group's pages the viewer can open, in the group's order: [{name, title}].
defineProps({
	pages: { type: Array, required: true },
	active: { type: Number, required: true },
});
const emit = defineEmits(["select"]);
</script>

<style scoped>
/* On a narrow screen the row scrolls sideways rather than wrapping. */
.page-app-tabs {
	display: flex;
	gap: 4px;
	overflow-x: auto;
	scrollbar-width: none;
}
.page-app-tab {
	flex: none;
	padding: 6px 12px;
	border: 0;
	border-radius: 8px;
	background: transparent;
	color: var(--ql-text-secondary);
	font: inherit;
	font-size: 13px;
	font-weight: 600;
	white-space: nowrap;
	cursor: pointer;
}
.page-app-tab:hover {
	background: var(--ql-subtle);
}
.page-app-tab[aria-selected="true"] {
	background: var(--ql-subtle);
	color: var(--ql-text);
}
</style>
