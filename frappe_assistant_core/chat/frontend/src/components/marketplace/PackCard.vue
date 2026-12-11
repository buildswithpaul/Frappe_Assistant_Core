<template>
	<button
		type="button"
		class="pack-card"
		:class="{ 'is-blocked': pack.blocked }"
		data-test="pack-card"
		@click="emit('open', pack.name)"
	>
		<span class="pack-card__media">
			<img
				v-if="pack.preview_url"
				class="pack-card__thumb"
				:src="pack.preview_url"
				alt=""
				loading="lazy"
				referrerpolicy="no-referrer"
				data-test="pack-thumb"
			/>
			<span v-else class="pack-card__thumb-empty" aria-hidden="true" data-test="pack-thumb-empty">
				<span class="lucide-package" />
			</span>
		</span>
		<span class="pack-card__body">
			<span class="pack-card__title">{{ pack.title }}</span>
			<span v-if="pack.description" class="pack-card__desc">{{ pack.description }}</span>
			<span class="pack-card__meta">
				<span v-if="pack.category" data-test="pack-category">{{ pack.category }}</span>
				<span v-if="pack.version">v{{ pack.version }}</span>
				<span v-if="repoTitle" class="pack-card__repo">{{ repoTitle }}</span>
			</span>
			<span class="pack-card__foot">
				<span class="pack-card__counts" data-test="pack-includes">{{ includes }}</span>
				<Badge v-if="pack.installed_status" :theme="statusTheme" size="sm" data-test="pack-status">
					{{ pack.installed_status }}
				</Badge>
			</span>
			<span v-if="pack.blocked" class="pack-card__blocked">
				{{ pack.block_reason || __("Blocked by the marketplace.") }}
			</span>
		</span>
	</button>
</template>

<script setup>
import { computed } from "vue";
import { Badge } from "frappe-ui";
import { __ } from "@/utils/i18n";
import { includesLine, statusTheme as themeFor } from "./packFormat";

const props = defineProps({
	pack: { type: Object, required: true },
	repoTitle: { type: String, default: "" },
});
const emit = defineEmits(["open"]);

const statusTheme = computed(() => themeFor(props.pack.installed_status));
const includes = computed(() => includesLine(props.pack.item_counts));
</script>

<style scoped>
/* The Connections card: 14px corners, the surface, a quiet hover; the first page's screenshot on top. */
.pack-card {
	display: flex;
	flex-direction: column;
	width: 100%;
	min-width: 0;
	padding: 0;
	overflow: hidden;
	font: inherit;
	text-align: left;
	color: var(--ql-text);
	background: var(--ql-surface);
	border: 1px solid var(--ql-border);
	border-radius: 14px;
	cursor: pointer;
	transition:
		border-color 0.15s ease,
		box-shadow 0.15s ease;
}

.pack-card:hover {
	border-color: var(--ql-border-hover);
	box-shadow: 0 2px 8px rgb(0 0 0 / 0.05);
}

.pack-card:focus-visible {
	outline: 2px solid var(--ql-accent);
	outline-offset: 2px;
}

.pack-card.is-blocked {
	border-color: color-mix(in srgb, var(--ql-danger) 40%, var(--ql-border));
}

.pack-card__media {
	display: block;
	flex: none;
	aspect-ratio: 16 / 9;
	overflow: hidden;
	background: var(--ql-subtle);
	border-bottom: 1px solid var(--ql-border);
}

.pack-card__thumb {
	display: block;
	width: 100%;
	height: 100%;
	object-fit: cover;
	object-position: top left;
}

.pack-card__thumb-empty {
	display: flex;
	align-items: center;
	justify-content: center;
	height: 100%;
	font-size: 28px;
	color: color-mix(in srgb, var(--ql-accent) 55%, var(--ql-text-muted));
	background: color-mix(in srgb, var(--ql-accent) 6%, var(--ql-subtle));
}

.pack-card__body {
	display: flex;
	flex: 1;
	flex-direction: column;
	gap: 4px;
	min-width: 0;
	padding: var(--ql-space-4);
}

.pack-card__title {
	min-width: 0;
	font-size: 15px;
	font-weight: 600;
	line-height: 1.35;
	overflow-wrap: anywhere;
}

.pack-card__desc {
	display: -webkit-box;
	overflow: hidden;
	font-size: 13px;
	line-height: 1.5;
	color: var(--ql-text-secondary);
	-webkit-line-clamp: 2;
	-webkit-box-orient: vertical;
}

.pack-card__meta,
.pack-card__counts {
	display: flex;
	flex-wrap: wrap;
	gap: 4px var(--ql-space-2);
	font-size: 12px;
	color: var(--ql-text-muted);
}

/* One line: the repo name trims first, the category and version stay whole. */
.pack-card__meta {
	flex-wrap: nowrap;
	white-space: nowrap;
}

.pack-card__meta > span {
	flex-shrink: 0;
}

.pack-card__meta > .pack-card__repo {
	flex-shrink: 1;
	min-width: 0;
	overflow: hidden;
	text-overflow: ellipsis;
}

.pack-card__meta > span + span::before {
	content: "·";
	margin-right: var(--ql-space-2);
}

.pack-card__foot {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: var(--ql-space-2);
	margin-top: 6px;
}

.pack-card__counts {
	color: var(--ql-text-secondary);
}

.pack-card__blocked {
	font-size: 12px;
	color: var(--ql-danger);
}
</style>
