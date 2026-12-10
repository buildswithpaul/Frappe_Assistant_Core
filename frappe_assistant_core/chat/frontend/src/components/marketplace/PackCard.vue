<template>
	<button type="button" class="pack-card" data-test="pack-card" @click="emit('open', pack.name)">
		<div class="pack-card__head">
			<div class="pack-card__title">{{ pack.title }}</div>
			<Badge v-if="pack.installed_status" :theme="statusTheme" data-test="pack-status">{{ pack.installed_status }}</Badge>
		</div>
		<p v-if="pack.description" class="pack-card__desc">{{ pack.description }}</p>
		<div class="pack-card__meta">
			<span v-if="pack.version">v{{ pack.version }}</span>
			<span v-if="repoTitle">{{ repoTitle }}</span>
		</div>
		<div class="pack-card__counts" data-test="pack-counts">{{ countsLine }}</div>
		<div v-if="pack.blocked" class="pack-card__blocked">{{ pack.block_reason || __("Blocked by the marketplace.") }}</div>
	</button>
</template>

<script setup>
import { computed } from "vue";
import { Badge } from "frappe-ui";
import { __ } from "@/utils/i18n";
import { countsLine as describeCounts } from "./packFormat";

const props = defineProps({
	pack: { type: Object, required: true },
	repoTitle: { type: String, default: "" },
});
const emit = defineEmits(["open"]);

const STATUS_THEMES = { Installed: "green", "Update available": "blue", Blocked: "red", Incompatible: "orange" };
const statusTheme = computed(() => STATUS_THEMES[props.pack.installed_status] || "gray");
const countsLine = computed(() => describeCounts(props.pack.item_counts));
</script>

<style scoped>
.pack-card {
	display: flex;
	flex-direction: column;
	gap: 6px;
	width: 100%;
	min-width: 0;
	padding: 14px 16px;
	text-align: left;
	background: var(--ql-surface);
	border: 1px solid var(--ql-border);
	border-radius: var(--ql-radius-lg);
	color: var(--ql-text);
	cursor: pointer;
	transition: border-color 0.15s ease;
}
.pack-card:hover {
	border-color: var(--ql-border-hover);
}
.pack-card__head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
}
.pack-card__title {
	font-weight: 600;
	overflow-wrap: anywhere;
}
.pack-card__desc {
	margin: 0;
	font-size: 13px;
	color: var(--ql-text-secondary);
	display: -webkit-box;
	-webkit-line-clamp: 2;
	-webkit-box-orient: vertical;
	overflow: hidden;
}
.pack-card__meta,
.pack-card__counts {
	display: flex;
	flex-wrap: wrap;
	gap: 8px;
	font-size: 12px;
	color: var(--ql-text-muted);
}
.pack-card__blocked {
	font-size: 12px;
	color: var(--ql-danger);
}
</style>
