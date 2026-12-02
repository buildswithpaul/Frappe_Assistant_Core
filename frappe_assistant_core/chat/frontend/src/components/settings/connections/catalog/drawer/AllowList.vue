<template>
	<section v-if="lines.length" class="allow-list" data-test="allow-list">
		<h3 class="allow-list__heading">{{ __("{0} will ask you to allow", [vendor]) }}</h3>
		<ul class="allow-list__lines">
			<li v-for="line in lines" :key="line" class="allow-list__line" data-test="allow-line">
				<span class="lucide-check allow-list__icon" aria-hidden="true" />
				<span>{{ line }}</span>
			</li>
		</ul>
	</section>
</template>

<script setup>
import { __ } from "@/utils/i18n";

// The plain-language permissions the sign-in will ask for. Nothing is shown
// when there are none to name (an AR before app permissions, or none ticked).
defineProps({
	lines: { type: Array, default: () => [] },
	// Who runs the sign-in: the connector's publisher, else its title.
	vendor: { type: String, default: "" },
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
	font-size: 12px;
	font-weight: 600;
	letter-spacing: 0.04em;
	text-transform: uppercase;
	color: var(--ql-text-secondary);
}

.allow-list__lines {
	display: grid;
	gap: var(--ql-space-2);
	margin: 0;
	padding: 0;
	list-style: none;
}

.allow-list__line {
	display: flex;
	align-items: flex-start;
	gap: 10px;
	font-size: 14px;
	line-height: 1.45;
	color: var(--ql-text-secondary);
}

.allow-list__icon {
	flex: none;
	width: 16px;
	height: 16px;
	margin-top: 1px;
}
</style>
