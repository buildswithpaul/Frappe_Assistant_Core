<template>
	<header class="page-app-header">
		<div class="page-app-header-row">
			<h1 class="page-app-title" :title="title">{{ title }}</h1>
			<div class="page-app-actions">
				<PageAppInstall part="button" />
				<button
					v-if="canAsk"
					type="button"
					class="page-app-icon"
					data-test="page-app-ask"
					:aria-label="__('Ask FACO')"
					:title="__('Ask FACO')"
					@click="emit('ask')"
				>
					<svg viewBox="0 0 24 24" aria-hidden="true">
						<path d="M21 12a8 8 0 01-11.6 7.1L4 20l1-4.6A8 8 0 1121 12z" />
					</svg>
				</button>
				<button
					type="button"
					class="page-app-icon"
					data-test="page-app-present"
					:aria-label="__('Present')"
					:title="__('Present')"
					@click="emit('present')"
				>
					<svg viewBox="0 0 24 24" aria-hidden="true">
						<path d="M3 4h18v12H3zM12 16v4M8 20h8" />
					</svg>
				</button>
				<button
					type="button"
					class="page-app-icon"
					data-test="page-app-refresh"
					:aria-label="__('Refresh')"
					:title="__('Refresh')"
					@click="emit('refresh')"
				>
					<svg viewBox="0 0 24 24" aria-hidden="true">
						<path d="M4 4v6h6M20 20v-6h-6M5.6 15a7 7 0 0011.8 2.6L20 14M4 10l2.6-3.6A7 7 0 0118.4 9" />
					</svg>
				</button>
			</div>
		</div>
		<PageAppInstall part="steps" />
		<slot />
	</header>
</template>

<script setup>
import { __ } from "@/utils/i18n";

import PageAppInstall from "./PageAppInstall.vue";

defineProps({ title: { type: String, default: "" }, canAsk: { type: Boolean, default: false } });
const emit = defineEmits(["refresh", "present", "ask"]);
</script>

<style scoped>
/* Clear of the notch and status bar when installed full screen. */
.page-app-header {
	display: flex;
	flex-direction: column;
	gap: 8px;
	padding: calc(10px + env(safe-area-inset-top)) 16px 10px;
	border-bottom: 1px solid var(--ql-border);
	background: var(--ql-surface);
}
.page-app-header-row {
	display: flex;
	align-items: center;
	gap: 12px;
}
.page-app-title {
	flex: 1;
	min-width: 0;
	margin: 0;
	overflow: hidden;
	font-size: 16px;
	font-weight: 600;
	white-space: nowrap;
	text-overflow: ellipsis;
}
.page-app-actions {
	display: flex;
	align-items: center;
	gap: 8px;
}
.page-app-icon {
	display: grid;
	place-items: center;
	width: 32px;
	height: 32px;
	border: 0;
	border-radius: 8px;
	background: transparent;
	color: var(--ql-text-secondary);
	cursor: pointer;
}
.page-app-icon:hover {
	background: var(--ql-subtle);
}
.page-app-icon svg {
	width: 18px;
	height: 18px;
	fill: none;
	stroke: currentColor;
	stroke-width: 2;
	stroke-linecap: round;
	stroke-linejoin: round;
}
</style>
