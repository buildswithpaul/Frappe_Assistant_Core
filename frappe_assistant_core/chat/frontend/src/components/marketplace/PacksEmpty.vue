<template>
	<div class="packs-empty" data-test="packs-empty">
		<span class="lucide-package packs-empty__icon" aria-hidden="true" />
		<template v-if="filtered">
			<h2 class="packs-empty__title">{{ __("No packs match these filters") }}</h2>
			<p class="packs-empty__text">{{ __("Try another repo, or show every kind of pack.") }}</p>
			<Button variant="outline" data-test="clear-filters" @click="emit('clear')">{{ __("Clear filters") }}</Button>
		</template>
		<template v-else>
			<h2 class="packs-empty__title">{{ __("No packs yet") }}</h2>
			<p class="packs-empty__text">
				{{
					syncFailed
						? __("A repo could not be synced. The Repos list says what went wrong.")
						: __("Packs appear here once a repo syncs. Add a repo you trust to see what it offers.")
				}}
			</p>
			<Button variant="outline" icon-left="lucide-plus" data-test="empty-add-repo" @click="emit('add-repo')">
				{{ __("Add repo") }}
			</Button>
		</template>
	</div>
</template>

<script setup>
import { Button } from "frappe-ui";
import { __ } from "@/utils/i18n";

// The Packs list with nothing to show: filtered to nothing, or no repo has given it packs yet.
defineProps({
	filtered: { type: Boolean, default: false },
	syncFailed: { type: Boolean, default: false },
});
const emit = defineEmits(["clear", "add-repo"]);
</script>

<style scoped>
.packs-empty {
	display: flex;
	flex-direction: column;
	align-items: center;
	gap: var(--ql-space-2);
	padding: 56px var(--ql-space-6);
	text-align: center;
	border: 1px dashed var(--ql-border);
	border-radius: 14px;
}

.packs-empty__icon {
	margin-bottom: var(--ql-space-2);
	font-size: 28px;
	color: var(--ql-text-muted);
}

.packs-empty__title {
	margin: 0;
	font-size: 15px;
	font-weight: 600;
	color: var(--ql-text);
}

.packs-empty__text {
	max-width: 46ch;
	margin: 0 0 var(--ql-space-3);
	font-size: 13px;
	line-height: 1.5;
	color: var(--ql-text-secondary);
}
</style>
