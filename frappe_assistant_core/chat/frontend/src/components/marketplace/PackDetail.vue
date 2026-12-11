<template>
	<div class="pack-detail">
		<router-link :to="{ name: 'marketplace' }" class="pack-detail__back">
			<span class="lucide-chevron-left" aria-hidden="true" />{{ __("All packs") }}
		</router-link>

		<div v-if="!record && !loadFailed" class="pack-detail__empty">{{ __("Loading…") }}</div>
		<div v-else-if="!record" class="pack-detail__empty">{{ __("This pack is no longer listed.") }}</div>
		<template v-else>
			<header class="pack-detail__head">
				<div class="pack-detail__text">
					<h1 class="pack-detail__title">{{ record.title }}</h1>
					<p v-if="record.description" class="pack-detail__desc">{{ record.description }}</p>
					<p class="pack-detail__meta">
						<span v-if="record.version">v{{ record.version }}</span>
						<span v-if="record.author">{{ record.author }}</span>
						<span v-if="record.installed_status">{{ statusLine }}</span>
					</p>
				</div>
				<div class="pack-detail__actions">
					<Button v-if="!record.installed" variant="solid" :disabled="!preview" data-test="install" @click="showInstall = true">
						{{ __("Install") }}
					</Button>
					<template v-else>
						<Button v-if="record.installed_status === 'Update available'" variant="solid" data-test="update" @click="openMove('update')">
							{{ __("Update") }}
						</Button>
						<Button v-if="record.can_roll_back" data-test="rollback" @click="openMove('rollback')">{{ __("Roll back") }}</Button>
						<Button theme="red" :disabled="!installedContents" data-test="uninstall" @click="showUninstall = true">{{ __("Uninstall") }}</Button>
					</template>
				</div>
			</header>

			<div v-if="skipped.length" class="pack-detail__notice" role="status" data-test="skipped">
				<p>{{ __("Some items were not installed:") }}</p>
				<ul>
					<li v-for="entry in skipped" :key="entry.key">{{ __("{0}: {1}", [entry.key, entry.reason]) }}</li>
				</ul>
			</div>

			<template v-if="record.installed">
				<PackRecords v-if="installedContents" :items="installedContents.records" :copying="copying" @copy="makeLocalCopy" />
				<PackContents v-if="installedContents" :preview="installedContents" :heading="installedHeading" />
			</template>
			<PackContents v-else-if="preview" :preview="preview" />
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
import { Button } from "frappe-ui";
import { useMarketplaceStore } from "@/stores/marketplaceStore";
import { useToast } from "@/composables/useToast";
import { __ } from "@/utils/i18n";
import ConfirmDialog from "@/components/settings/connections/ConfirmDialog.vue";
import InstallDialog from "./InstallDialog.vue";
import PackContents from "./PackContents.vue";
import PackRecords from "./PackRecords.vue";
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
const statusLine = computed(() =>
	record.value.installed_version
		? __("{0} · installed v{1}", [record.value.installed_status, record.value.installed_version])
		: record.value.installed_status
);
const installedHeading = computed(() =>
	__("Installed version {0} at commit {1}", [installedContents.value.version || "—", (installedContents.value.commit || "").slice(0, 12)])
);
const uninstallMessage = computed(() =>
	record.value ? __("Uninstall {0}? This deletes: {1}.", [record.value.title, recordsLine(installedContents.value?.records)]) : ""
);
const errorText = (err) => err?.userMessage || err?.message || __("Something went wrong. Please try again.");

onMounted(async () => {
	// A deep link lands here before the list has loaded, or with a filter that hides this pack.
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
	gap: var(--ql-space-6);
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
.pack-detail__head {
	display: flex;
	flex-wrap: wrap;
	align-items: flex-end;
	justify-content: space-between;
	gap: var(--ql-space-4);
}
.pack-detail__text {
	flex: 1 1 260px;
	min-width: 0;
}
.pack-detail__title {
	margin: 0;
	font-family: var(--ql-font-display, Georgia, "Source Serif 4", serif);
	font-size: 28px;
	font-weight: 600;
	line-height: 1.15;
	letter-spacing: -0.01em;
	color: var(--ql-text);
}
.pack-detail__desc {
	margin: 6px 0 0;
	color: var(--ql-text-secondary);
}
.pack-detail__meta {
	display: flex;
	flex-wrap: wrap;
	gap: 10px;
	margin: 6px 0 0;
	font-size: 12px;
	color: var(--ql-text-muted);
}
.pack-detail__actions {
	display: flex;
	flex-wrap: wrap;
	gap: 8px;
}
.pack-detail__notice {
	padding: 10px 12px;
	font-size: 13px;
	color: var(--ql-text);
	background: var(--ql-gold-soft);
	border-radius: var(--ql-radius-md);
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
</style>
