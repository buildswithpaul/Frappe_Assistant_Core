<template>
	<!-- Carries the scope itself: without a directory the Connected view shows it on its own. -->
	<article :class="['custom-url-card', FUI_SCOPE]" data-test="custom-url-card">
		<div class="custom-url-card__top">
			<span class="custom-url-card__mark" aria-hidden="true">
				<span class="lucide-link custom-url-card__icon" />
			</span>
			<h3 class="custom-url-card__title">{{ __("Don't see your app?") }}</h3>
		</div>
		<p class="custom-url-card__text">{{ __("Connect any MCP server by its URL.") }}</p>
		<Button
			class="custom-url-card__action"
			variant="outline"
			icon-left="lucide-plus"
			data-test="custom-url"
			@click="emit('open')"
		>
			{{ __("Connect by URL") }}
		</Button>
	</article>
</template>

<script setup>
import { Button } from "frappe-ui";
import { FUI_SCOPE } from "@/constants/frappeUiScope";
import { __ } from "@/utils/i18n";

// The way in for a server the directory doesn't list: the page answers it with the add wizard.
const emit = defineEmits(["open"]);
</script>

<style scoped>
.custom-url-card {
	position: relative;
	display: flex;
	flex-direction: column;
	align-items: flex-start;
	justify-content: center;
	gap: 10px;
	min-width: 0;
	min-height: 168px;
	box-sizing: border-box;
	padding: 16px;
	border: 1px dashed var(--ql-border-hover);
	border-radius: 14px;
	background: transparent;
	color: var(--ql-text);
	transition: background-color 0.2s ease;
}

.custom-url-card:hover {
	background: var(--ql-surface);
}

.custom-url-card__top {
	display: flex;
	align-items: center;
	gap: 12px;
}

.custom-url-card__mark {
	display: grid;
	flex: none;
	place-items: center;
	width: 40px;
	height: 40px;
	border-radius: 11px;
	background: var(--ql-subtle);
	color: var(--ql-text-secondary);
}

.custom-url-card__icon {
	font-size: 16px;
}

.custom-url-card__title {
	margin: 0;
	font-size: 14.5px;
	font-weight: 600;
}

.custom-url-card__text {
	margin: 0;
	font-size: 13px;
	line-height: 1.5;
	color: var(--ql-text-secondary);
}

/* The whole card is the button's target. */
.custom-url-card__action::after {
	content: "";
	position: absolute;
	inset: 0;
	border-radius: 14px;
	cursor: pointer;
}

.custom-url-card__action:focus-visible {
	outline: none;
}

.custom-url-card__action:focus-visible::after {
	outline: 2px solid var(--ql-accent);
	outline-offset: 2px;
}

@media (max-width: 640px) {
	.custom-url-card {
		min-height: 0;
		padding: 12px;
	}
}
</style>
