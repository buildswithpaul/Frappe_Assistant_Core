<template>
	<section v-if="lines.length" class="allow-list" data-test="allow-list">
		<h3 class="allow-list__heading">{{ __("You'll be asked to allow") }}</h3>
		<ul class="allow-list__lines">
			<li v-for="line in lines" :key="line" class="allow-list__line" data-test="allow-line">{{ line }}</li>
		</ul>
	</section>
</template>

<script setup>
import { __ } from "@/utils/i18n";

// The plain-language permissions the sign-in will ask for. Nothing is shown
// when there are none to name (an AR before app permissions, or none ticked).
defineProps({
	lines: { type: Array, default: () => [] },
});
</script>

<style scoped>
.allow-list {
	display: flex;
	flex-direction: column;
	gap: var(--ql-space-2);
}

.allow-list__heading {
	margin: 0;
	font-size: 0.75rem;
	font-weight: 600;
	color: var(--ql-text-muted);
}

.allow-list__lines {
	display: flex;
	flex-direction: column;
	gap: 4px;
	margin: 0;
	padding: 0 0 0 1.1em;
	font-size: 0.8125rem;
	line-height: 1.5;
	color: var(--ql-text);
}

.allow-list__line::marker {
	color: var(--ql-text-muted);
}
</style>
