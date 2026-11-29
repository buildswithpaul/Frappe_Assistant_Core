<template>
	<button type="button" class="custom-url-tile" data-test="custom-url-tile" @click="$emit('open')">
		<span class="custom-url-tile__mark" aria-hidden="true">+</span>
		<span class="custom-url-tile__identity">
			<span class="custom-url-tile__title">{{ __("Custom URL") }}</span>
			<span class="custom-url-tile__sub">{{ __("Any MCP server") }}</span>
		</span>
	</button>
</template>

<script setup>
import { __ } from "@/utils/i18n";

// The way in for a server the directory doesn't list: opens the add wizard.
defineEmits(["open"]);
</script>

<style scoped>
.custom-url-tile {
	display: flex;
	align-items: center;
	gap: var(--ql-space-3);
	min-width: 0;
	padding: var(--ql-space-4);
	border: 1px dashed var(--ql-border-hover);
	border-radius: var(--ql-radius-lg);
	background: transparent;
	font: inherit;
	text-align: left;
	color: var(--ql-text);
	cursor: pointer;
	transition: border-color 0.12s ease, background-color 0.12s ease;
}

.custom-url-tile:hover {
	border-color: var(--ql-accent);
	background: var(--ql-accent-soft);
}

.custom-url-tile:focus-visible {
	outline: 2px solid var(--ql-accent);
	outline-offset: 2px;
}

.custom-url-tile__mark {
	display: inline-flex;
	flex: none;
	align-items: center;
	justify-content: center;
	width: 40px;
	height: 40px;
	border: 1px solid var(--ql-border);
	border-radius: var(--ql-radius-md);
	background: var(--ql-subtle);
	font-size: 1.25rem;
	color: var(--ql-text-secondary);
}

.custom-url-tile__identity {
	display: flex;
	flex-direction: column;
	min-width: 0;
}

.custom-url-tile__title {
	font-size: 0.875rem;
	font-weight: 600;
}

.custom-url-tile__sub {
	font-size: 0.75rem;
	color: var(--ql-text-muted);
}
</style>
