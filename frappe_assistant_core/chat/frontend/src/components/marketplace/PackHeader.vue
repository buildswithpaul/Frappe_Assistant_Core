<template>
	<header class="pack-header" data-test="pack-header">
		<span class="pack-header__icon" aria-hidden="true"><span class="lucide-package" /></span>
		<div class="pack-header__identity">
			<div class="pack-header__line">
				<h1 class="pack-header__title">{{ pack.title }}</h1>
				<Badge v-if="pack.category" theme="gray" size="sm" data-test="pack-category">{{ pack.category }}</Badge>
				<Badge v-if="pack.installed_status" :theme="statusTheme(pack.installed_status)" size="sm" data-test="pack-status">
					{{ pack.installed_status }}
				</Badge>
			</div>
			<p v-if="pack.description" class="pack-header__desc">{{ pack.description }}</p>
			<p class="pack-header__meta">
				<span v-if="pack.version">v{{ pack.version }}</span>
				<span v-if="pack.author">{{ __("by {0}", [pack.author]) }}</span>
				<span v-if="repoTitle">{{ repoTitle }}</span>
			</p>
		</div>
	</header>
</template>

<script setup>
import { Badge } from "frappe-ui";
import { __ } from "@/utils/i18n";
import { statusTheme } from "./packFormat";

defineProps({
	// The pack's catalogue row from list_packs.
	pack: { type: Object, required: true },
	repoTitle: { type: String, default: "" },
});
</script>

<style scoped>
.pack-header {
	display: flex;
	align-items: flex-start;
	gap: var(--ql-space-4);
}

.pack-header__icon {
	display: inline-flex;
	flex: none;
	align-items: center;
	justify-content: center;
	width: 48px;
	height: 48px;
	font-size: 24px;
	color: var(--ql-accent);
	background: color-mix(in srgb, var(--ql-accent) 10%, var(--ql-surface));
	border-radius: 12px;
}

.pack-header__identity {
	flex: 1;
	min-width: 0;
}

.pack-header__line {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 4px var(--ql-space-2);
}

.pack-header__title {
	margin: 0;
	font-family: var(--ql-font-display, Georgia, "Source Serif 4", serif);
	font-size: 26px;
	font-weight: 600;
	line-height: 1.15;
	letter-spacing: -0.01em;
	color: var(--ql-text);
	overflow-wrap: anywhere;
}

.pack-header__desc {
	max-width: 70ch;
	margin: 6px 0 0;
	font-size: 14px;
	line-height: 1.5;
	color: var(--ql-text-secondary);
}

.pack-header__meta {
	display: flex;
	flex-wrap: wrap;
	gap: 4px var(--ql-space-2);
	margin: 6px 0 0;
	font-size: 12px;
	color: var(--ql-text-muted);
}

.pack-header__meta > span + span::before {
	content: "·";
	margin-right: var(--ql-space-2);
}
</style>
