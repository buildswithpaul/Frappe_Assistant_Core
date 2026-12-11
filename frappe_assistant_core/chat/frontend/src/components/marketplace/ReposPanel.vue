<template>
	<aside class="repos-panel" :aria-label="__('Repos')" data-test="repos-panel">
		<div class="repos-panel__head">
			<h2 class="repos-panel__title">{{ __("Repos") }}</h2>
			<Button size="sm" variant="outline" icon-left="lucide-plus" data-test="repo-add" @click="emit('add')">
				{{ __("Add repo") }}
			</Button>
		</div>

		<p v-if="!repos.length" class="repos-panel__none">{{ __("No repos yet.") }}</p>
		<ul v-else class="repos-panel__list">
			<li v-for="repo in repos" :key="repo.name" class="repo-row" :data-test="`repo-${repo.name}`">
				<div class="repo-row__identity">
					<span class="repo-row__title">{{ repo.title || repo.url }}</span>
					<Badge v-if="repo.is_official" theme="blue" size="sm">{{ __("Official") }}</Badge>
				</div>
				<a class="repo-row__url" :href="repo.url" target="_blank" rel="noopener noreferrer" :title="repo.url">
					{{ shortUrl(repo.url) }}
				</a>
				<p class="repo-row__status" :class="`is-${state(repo)}`">
					<span class="repo-row__dot" aria-hidden="true" />
					<span>{{ syncLine(repo) }}</span>
					<span v-if="repo.last_synced_on" class="repo-row__packs">{{ packsLabel(repo) }}</span>
				</p>
				<p v-if="repo.sync_error" class="repo-row__error" data-test="repo-sync-error">{{ repo.sync_error }}</p>
				<details v-if="repo.sync_notices?.length" class="repo-row__notices" data-test="repo-notices">
					<summary>{{ noticesLine(repo.sync_notices.length) }}</summary>
					<ul>
						<li v-for="note in repo.sync_notices" :key="note">{{ note }}</li>
					</ul>
				</details>

				<div class="repo-row__controls">
					<label class="repo-row__auto">
						<Switch
							:model-value="Boolean(repo.auto_update)"
							data-test="repo-auto-update"
							@update:model-value="(on) => emit('auto-update', repo.name, on)"
						/>
						<span>{{ __("Auto-update") }}</span>
					</label>
					<div class="repo-row__actions">
						<Button
							size="sm"
							variant="ghost"
							icon-left="lucide-refresh-cw"
							:loading="busy === repo.name"
							data-test="repo-sync"
							@click="emit('sync', repo.name)"
						>
							{{ __("Sync") }}
						</Button>
						<Button
							v-if="!repo.is_official"
							size="sm"
							variant="ghost"
							theme="red"
							icon="lucide-trash-2"
							:aria-label="__('Remove {0}', [repo.title || repo.url])"
							data-test="repo-remove"
							@click="emit('remove', repo.name)"
						/>
					</div>
				</div>
			</li>
		</ul>
	</aside>
</template>

<script setup>
import { Badge, Button, Switch } from "frappe-ui";
import { formatRelativeTime } from "@/composables/useFormatters";
import { __ } from "@/utils/i18n";

// The Packs tab's right-hand column: where packs come from, and how each source stays current.
defineProps({
	repos: { type: Array, default: () => [] },
	// The repo whose sync is running.
	busy: { type: String, default: "" },
});
const emit = defineEmits(["add", "remove", "sync", "auto-update"]);

const shortUrl = (url) => (url || "").replace(/^https?:\/\//, "").replace(/\/$/, "");

function state(repo) {
	if (repo.sync_error) return "error";
	return repo.last_synced_on ? "ok" : "never";
}

const noticesLine = (n) => (n === 1 ? __("1 note from the last sync") : __("{0} notes from the last sync", [n]));

function syncLine(repo) {
	if (repo.sync_error) return __("Sync failed");
	if (!repo.last_synced_on) return __("Not synced yet");
	return __("Synced {0}", [formatRelativeTime(repo.last_synced_on)]);
}

const packsLabel = (repo) => {
	const n = repo.pack_count ?? 0;
	return n === 1 ? __("1 pack") : __("{0} packs", [n]);
};
</script>

<style scoped>
/* What the last sync noticed but did not refuse, such as a page with no preview. */
.repo-row__notices {
	font-size: 12px;
	color: var(--ql-text-secondary);
}

.repo-row__notices summary {
	cursor: pointer;
	color: var(--ql-warning);
}

.repo-row__notices ul {
	display: flex;
	flex-direction: column;
	gap: 2px;
	margin: var(--ql-space-1) 0 0;
	padding-left: 18px;
	line-height: 1.45;
}

.repos-panel {
	display: flex;
	flex-direction: column;
	gap: var(--ql-space-3);
	min-width: 0;
	padding: var(--ql-space-4);
	background: var(--ql-surface);
	border: 1px solid var(--ql-border);
	border-radius: 14px;
}

.repos-panel__head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: var(--ql-space-2);
}

.repos-panel__title {
	margin: 0;
	font-size: 13px;
	font-weight: 600;
	color: var(--ql-text-secondary);
}

.repos-panel__none {
	margin: 0;
	font-size: 13px;
	color: var(--ql-text-muted);
}

.repos-panel__list {
	display: flex;
	flex-direction: column;
	margin: 0;
	padding: 0;
	list-style: none;
}

.repo-row {
	display: flex;
	flex-direction: column;
	gap: 4px;
	padding: var(--ql-space-3) 0;
	border-top: 1px solid var(--ql-border);
}

.repo-row:first-child {
	padding-top: 0;
	border-top: none;
}

.repo-row:last-child {
	padding-bottom: 0;
}

.repo-row__identity {
	display: flex;
	align-items: center;
	gap: var(--ql-space-2);
	min-width: 0;
}

.repo-row__title {
	min-width: 0;
	overflow: hidden;
	font-size: 14px;
	font-weight: 600;
	color: var(--ql-text);
	text-overflow: ellipsis;
	white-space: nowrap;
}

.repo-row__url {
	overflow: hidden;
	font-size: 12px;
	color: var(--ql-text-muted);
	text-decoration: none;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.repo-row__url:hover {
	color: var(--ql-accent);
	text-decoration: underline;
	text-underline-offset: 2px;
}

.repo-row__status {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 6px;
	margin: 2px 0 0;
	font-size: 12px;
	color: var(--ql-text-secondary);
}

.repo-row__dot {
	width: 7px;
	height: 7px;
	border-radius: 50%;
	background: var(--ql-text-muted);
}

.repo-row__status.is-ok .repo-row__dot {
	background: var(--ql-success);
}

.repo-row__status.is-error {
	color: var(--ql-danger);
}

.repo-row__status.is-error .repo-row__dot {
	background: var(--ql-danger);
}

.repo-row__packs::before {
	content: "·";
	margin-right: 6px;
}

.repo-row__error {
	margin: 0;
	padding: 6px var(--ql-space-2);
	font-size: 12px;
	line-height: 1.45;
	color: var(--ql-danger);
	background: color-mix(in srgb, var(--ql-danger) 8%, var(--ql-surface));
	border-radius: var(--ql-radius-sm);
	overflow-wrap: anywhere;
}

.repo-row__controls {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: var(--ql-space-2);
	margin-top: 4px;
}

.repo-row__auto {
	display: flex;
	align-items: center;
	gap: 6px;
	font-size: 13px;
	color: var(--ql-text-secondary);
	cursor: pointer;
}

.repo-row__actions {
	display: flex;
	align-items: center;
	gap: 2px;
}
</style>
