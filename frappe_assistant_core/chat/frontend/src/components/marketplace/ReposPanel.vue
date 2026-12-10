<template>
	<section class="repos-panel" :aria-label="__('Repos')">
		<div class="repos-panel__head">
			<h2 class="repos-panel__title">{{ __("Repos") }}</h2>
			<Button variant="solid" data-test="repo-add" @click="emit('add')">{{ __("Add repo") }}</Button>
		</div>
		<ul class="repos-panel__list">
			<li v-for="repo in repos" :key="repo.name" class="repo-row" :data-test="`repo-${repo.name}`">
				<div class="repo-row__main">
					<div class="repo-row__title">
						{{ repo.title || repo.url }}
						<Badge v-if="repo.is_official" theme="blue">{{ __("Official") }}</Badge>
					</div>
					<a class="repo-row__url" :href="repo.url" target="_blank" rel="noopener noreferrer">{{ repo.url }}</a>
					<div class="repo-row__meta">
						<span>{{ syncLine(repo) }}</span>
						<span>{{ __("{0} packs", [repo.pack_count ?? 0]) }}</span>
					</div>
					<p v-if="repo.sync_error" class="repo-row__error" data-test="repo-sync-error">{{ repo.sync_error }}</p>
				</div>
				<div class="repo-row__actions">
					<label class="repo-row__auto">
						<Switch
							:model-value="Boolean(repo.auto_update)"
							data-test="repo-auto-update"
							@update:model-value="(on) => emit('auto-update', repo.name, on)"
						/>
						<span>{{ __("Auto-update") }}</span>
					</label>
					<Button data-test="repo-sync" :loading="busy === repo.name" @click="emit('sync', repo.name)">
						{{ __("Sync now") }}
					</Button>
					<Button v-if="!repo.is_official" theme="red" data-test="repo-remove" @click="emit('remove', repo.name)">
						{{ __("Remove") }}
					</Button>
				</div>
			</li>
		</ul>
	</section>
</template>

<script setup>
import { Badge, Button, Switch } from "frappe-ui";
import { __ } from "@/utils/i18n";

defineProps({
	repos: { type: Array, default: () => [] },
	// The repo whose sync is running.
	busy: { type: String, default: "" },
});
const emit = defineEmits(["add", "remove", "sync", "auto-update"]);

function syncLine(repo) {
	if (!repo.last_synced_on) return __("Not synced yet");
	return __("{0} · synced {1}", [repo.sync_status || "", repo.last_synced_on]);
}
</script>

<style scoped>
.repos-panel {
	display: flex;
	flex-direction: column;
	gap: 12px;
	padding: 16px;
	margin-bottom: 16px;
	background: var(--ql-surface);
	border: 1px solid var(--ql-border);
	border-radius: var(--ql-radius-lg);
}
.repos-panel__head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
}
.repos-panel__title {
	margin: 0;
	font-size: 15px;
	font-weight: 600;
	color: var(--ql-text);
}
.repos-panel__list {
	display: flex;
	flex-direction: column;
	gap: 10px;
	margin: 0;
	padding: 0;
	list-style: none;
}
.repo-row {
	display: flex;
	flex-wrap: wrap;
	align-items: flex-start;
	justify-content: space-between;
	gap: 10px;
	padding-top: 10px;
	border-top: 1px solid var(--ql-border);
}
.repo-row:first-child {
	padding-top: 0;
	border-top: none;
}
.repo-row__main {
	display: flex;
	flex-direction: column;
	gap: 2px;
	min-width: 0;
	flex: 1 1 240px;
}
.repo-row__title {
	display: flex;
	align-items: center;
	gap: 6px;
	font-weight: 600;
	color: var(--ql-text);
}
.repo-row__url {
	font-size: 12px;
	color: var(--ql-text-muted);
	overflow-wrap: anywhere;
}
.repo-row__meta {
	display: flex;
	flex-wrap: wrap;
	gap: 8px;
	font-size: 12px;
	color: var(--ql-text-muted);
}
.repo-row__error {
	margin: 4px 0 0;
	font-size: 12px;
	color: var(--ql-danger);
	overflow-wrap: anywhere;
}
.repo-row__actions {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 8px;
}
.repo-row__auto {
	display: flex;
	align-items: center;
	gap: 6px;
	font-size: 13px;
	color: var(--ql-text-secondary);
}
</style>
