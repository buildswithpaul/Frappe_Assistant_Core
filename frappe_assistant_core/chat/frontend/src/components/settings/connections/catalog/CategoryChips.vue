<template>
	<div ref="listRef" class="category-chips" role="tablist" :aria-label="__('Categories')" data-test="category-chips">
		<button
			v-for="(chip, index) in chips"
			:id="chipTabId(panelId, chip.value)"
			:key="chip.value"
			type="button"
			role="tab"
			class="category-chips__chip"
			:class="{ 'is-selected': chip.value === modelValue }"
			:aria-selected="chip.value === modelValue ? 'true' : 'false'"
			:aria-controls="panelId"
			:tabindex="chip.value === modelValue ? 0 : -1"
			@click="choose(index)"
			@keydown="onKeydown($event, index)"
		>
			{{ chip.label }}
		</button>
	</div>
</template>

<script>
// The id of the chip that labels the panel while its category is chosen ("" is All).
export const chipTabId = (panelId, value) => `${panelId}-tab-${value || "all"}`;
</script>

<script setup>
import { computed, nextTick, ref } from "vue";
import { __ } from "@/utils/i18n";
import { categoryTitle } from "./appDirectory";

// The directory's category filter: tabs over the one panel of sections, "" being All.
const props = defineProps({
	categories: { type: Array, required: true },
	modelValue: { type: String, default: "" },
	panelId: { type: String, required: true },
});

const emit = defineEmits(["update:modelValue"]);

const listRef = ref(null);

const chips = computed(() => [
	{ value: "", label: __("All") },
	...props.categories.map((value) => ({ value, label: categoryTitle(value) })),
]);

function choose(index) {
	emit("update:modelValue", chips.value[index].value);
}

const KEY_STEPS = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

// Arrow keys move along the chips and choose as they go; Home and End jump to either end.
async function onKeydown(event, index) {
	const last = chips.value.length - 1;
	let next;
	if (event.key in KEY_STEPS) next = (index + KEY_STEPS[event.key] + last + 1) % (last + 1);
	else if (event.key === "Home") next = 0;
	else if (event.key === "End") next = last;
	else return;
	event.preventDefault();
	choose(next);
	await nextTick();
	listRef.value?.querySelectorAll('[role="tab"]')[next]?.focus();
}
</script>

<style scoped>
.category-chips {
	display: flex;
	flex-wrap: wrap;
	gap: 6px;
}

.category-chips__chip {
	height: 30px;
	padding: 0 12px;
	border: 1px solid var(--ql-border);
	border-radius: 999px;
	background: var(--ql-surface);
	font: inherit;
	font-size: 13px;
	font-weight: 500;
	color: var(--ql-text-secondary);
	white-space: nowrap;
	cursor: pointer;
}

.category-chips__chip:hover {
	border-color: var(--ql-border-hover);
	color: var(--ql-text);
}

.category-chips__chip.is-selected {
	border-color: var(--ql-text);
	background: var(--ql-text);
	color: var(--ql-bg);
}

.category-chips__chip:focus-visible {
	outline: 2px solid var(--ql-accent);
	outline-offset: 2px;
}

/* On a phone the chips stay on one line and scroll sideways. */
@media (max-width: 640px) {
	/* The block padding keeps the focus ring clear of the scroll clip. */
	.category-chips {
		flex-wrap: nowrap;
		overflow-x: auto;
		padding-block: 4px;
		margin-block: -4px;
		scrollbar-width: none;
	}

	.category-chips__chip {
		flex: none;
	}
}
</style>
