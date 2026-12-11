<template>
	<div class="pack-detail">
		<router-link :to="{ name: 'marketplace' }" class="pack-detail__back">
			<span class="lucide-chevron-left" aria-hidden="true" />{{ __("All packs") }}
		</router-link>

		<div v-if="!record && !loadFailed" class="pack-detail__empty">{{ __("Loading…") }}</div>
		<div v-else-if="!record" class="pack-detail__empty">{{ __("This pack is no longer listed.") }}</div>
		<template v-else>
			<PackHeader :pack="record" :repo-title="repo?.title || ''" />

			<div v-if="skipped.length" class="pack-detail__notice" role="status" data-test="skipped">
				<p>{{ __("Some items were not installed:") }}</p>
				<ul>
					<li v-for="entry in skipped" :key="entry.key">{{ __("{0}: {1}", [entry.key, entry.reason]) }}</li>
				</ul>
			</div>

			<div class="pack-detail__columns">
				<div class="pack-detail__main">
					<template v-if="record.installed">
						<PackRecords
							v-if="installedContents"
							:items="installedContents.records"
							:copying="copying"
							@copy="makeLocalCopy"
						/>
						<PackContents v-if="installedContents" :preview="installedContents" :heading="installedHeading" />
					</template>
					<PackContents v-else-if="preview" :preview="preview" />
					<div v-else class="pack-detail__placeholder" aria-busy="true" />
				</div>

				<PackSide
					class="pack-detail__side"
					:pack="record"
					:preview="preview"
					:repo-url="repo?.url || ''"
					:repo-title="repo?.title || ''"
					:commit="(record.installed ? installedContents?.commit : preview?.commit) || ''"
					:uninstall-ready="Boolean(installedContents)"
					@install="showInstall = true"
					@update="openMove('update')"
					@rollback="openMove('rollback')"
					@uninstall="showUninstall = true"
				/>
			</div>
		</template>

		<InstallDialog :open="showInstall" :preview="preview" :busy="busy" @install="install" @cancel="showInstall = false" />
		<UpdateDialog :open="Boolean(move)" :preview="move?.preview" :mode="move?.mode" :busy="busy" @confirm="applyMove" @cancel="move = null" />
		<ConfirmDialog
			:open="showUninstall"
			:title="__('Uninstall pack')"
			:message="uninstallMessage"
			:confirm-label="__('Uninstall')"
			destructive
			@confirm="uninstall"
			@cancel="showUninstall = false"
		/>
	</div>
</template>

<script setup>
import { computed, onMounted, ref } from "vue";
import { useMarketplaceStore } from "@/stores/marketplaceStore";
import { useToast } from "@/composables/useToast";
import { __ } from "@/utils/i18n";
import ConfirmDialog from "@/components/settings/connections/ConfirmDialog.vue";
import InstallDialog from "./InstallDialog.vue";
import PackContents from "./PackContents.vue";
import PackHeader from "./PackHeader.vue";
import PackRecords from "./PackRecords.vue";
import PackSide from "./PackSide.vue";
import UpdateDialog from "./UpdateDialog.vue";
import { recordsLine } from "./packFormat";

const props = defineProps({
	// The FAC Marketplace Pack name.
	pack: { type: String, required: true },
});

const store = useMarketplaceStore();
const { showError, showSuccess } = useToast();

const preview = ref(null);
// What the site runs from this pack once it is installed; the catalogue can be at a newer commit.
const installedContents = ref(null);
const loadFailed = ref(false);
const showInstall = ref(false);
const showUninstall = ref(false);
const move = ref(null);
const busy = ref(false);
const skipped = ref([]);
const copying = ref("");

const record = computed(() => store.packs.find((p) => p.name === props.pack) || null);
const repo = computed(() => store.repos.find((r) => r.name === record.value?.repo) || null);
const installedHeading = computed(() =>
	__("Installed version {0} at commit {1}", [installedContents.value.version || "—", (installedContents.value.commit || "").slice(0, 12)])
);
const uninstallMessage = computed(() =>
	record.value ? __("Uninstall {0}? This deletes: {1}.", [record.value.title, recordsLine(installedContents.value?.records)]) : ""
);
const errorText = (err) => err?.userMessage || err?.message || __("Something went wrong. Please try again.");

onMounted(async () => {
	// A deep link lands here before the list has loaded, or with a filter that hides this pack.
	if (!store.repos.length) store.loadRepos();
	if (!record.value) await store.loadPacks({ repo: null, kind: null });
	if (!record.value) {
		loadFailed.value = true;
		return;
	}
	await refresh();
});

// An installed pack shows what the site runs; one not installed shows the catalogue, to install from.
async function refresh() {
	try {
		if (record.value?.installed) {
			installedContents.value = await store.installedContents(record.value.installed);
		} else {
			installedContents.value = null;
			preview.value = await store.previewInstall(props.pack);
		}
	} catch (err) {
		showError(errorText(err));
	}
}

async function run(action) {
	busy.value = true;
	try {
		return await action();
	} catch (err) {
		showError(errorText(err));
	} finally {
		busy.value = false;
	}
}

const install = (pageRoles) =>
	run(async () => {
		const result = await store.install(props.pack, pageRoles);
		skipped.value = result?.skipped || [];
		showInstall.value = false;
		showSuccess(__("Pack installed"));
		await refresh();
	});

const openMove = (mode) =>
	run(async () => {
		const installed = record.value.installed;
		const answer = mode === "rollback" ? await store.previewRollback(installed) : await store.previewUpdate(installed);
		move.value = { mode, preview: answer };
	});

const applyMove = () =>
	run(async () => {
		const installed = record.value.installed;
		const result = move.value.mode === "rollback" ? await store.rollback(installed) : await store.update(installed);
		skipped.value = result?.skipped || [];
		move.value = null;
		await refresh();
	});

const uninstall = () =>
	run(async () => {
		showUninstall.value = false;
		await store.uninstall(record.value.installed);
		skipped.value = [];
		showSuccess(__("Pack uninstalled"));
		await refresh();
	});

async function makeLocalCopy(item) {
	copying.value = item.name;
	try {
		const name = await store.makeLocalCopy(item.doctype, item.name);
		showSuccess(__("Copied as {0}", [name]));
	} catch (err) {
		showError(errorText(err));
	} finally {
		copying.value = "";
	}
}
</script>

<style scoped>
.pack-detail {
	display: flex;
	flex-direction: column;
	gap: var(--ql-space-4);
}

.pack-detail__back {
	display: inline-flex;
	align-items: center;
	gap: 2px;
	align-self: flex-start;
	font-size: 13px;
	color: var(--ql-text-secondary);
	text-decoration: none;
}

.pack-detail__back:hover {
	color: var(--ql-accent);
}

.pack-detail__back:focus-visible {
	outline: 2px solid var(--ql-accent);
	outline-offset: 2px;
	border-radius: 4px;
}

.pack-detail__columns {
	display: grid;
	grid-template-columns: minmax(0, 1fr);
	gap: var(--ql-space-6);
	align-items: start;
}

.pack-detail__main {
	display: flex;
	flex-direction: column;
	gap: var(--ql-space-6);
	min-width: 0;
}

/* Below 1100px the side panel comes first, so Install is not under a long list; from there it sits
   beside the contents, like Connections. */
.pack-detail__side {
	order: -1;
}

@media (min-width: 1100px) {
	.pack-detail__columns {
		grid-template-columns: minmax(0, 1fr) 320px;
	}

	.pack-detail__side {
		order: 0;
	}
}

.pack-detail__notice {
	padding: var(--ql-space-3) var(--ql-space-4);
	font-size: 13px;
	color: var(--ql-text);
	background: var(--ql-gold-soft);
	border-radius: 10px;
}

.pack-detail__notice p {
	margin: 0 0 4px;
	font-weight: 600;
}

.pack-detail__notice ul {
	margin: 0;
	padding-left: 18px;
}

.pack-detail__empty {
	padding: 48px 16px;
	text-align: center;
	color: var(--ql-text-muted);
}

.pack-detail__placeholder {
	height: 220px;
	background: var(--ql-subtle);
	border-radius: 14px;
}
</style>
