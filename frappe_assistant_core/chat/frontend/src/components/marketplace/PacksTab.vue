<template>
	<div class="packs-tab">
		<div class="packs-tab__head">
			<div class="packs-tab__filters">
				<label class="packs-tab__filter">
					<span>{{ __("Repo") }}</span>
					<select v-model="repo" data-test="filter-repo">
						<option :value="null">{{ __("All repos") }}</option>
						<option v-for="r in store.repos" :key="r.name" :value="r.name">{{ r.title || r.url }}</option>
					</select>
				</label>
				<label class="packs-tab__filter">
					<span>{{ __("Contains") }}</span>
					<select v-model="kind" data-test="filter-kind">
						<option :value="null">{{ __("Anything") }}</option>
						<option v-for="k in KINDS" :key="k.value" :value="k.value">{{ k.label }}</option>
					</select>
				</label>
			</div>
			<Button data-test="open-repos" :aria-expanded="String(showRepos)" @click="showRepos = !showRepos">
				{{ __("Repos") }}
			</Button>
		</div>

		<ReposPanel
			v-if="showRepos"
			:repos="store.repos"
			:busy="syncing"
			@add="showAdd = true"
			@remove="(name) => (removing = name)"
			@sync="sync"
			@auto-update="setAutoUpdate"
		/>

		<SkippedPacksNotice
			v-if="store.skipped.length"
			:notices="store.skipped"
			@open="(name) => emit('open', name)"
		/>

		<p v-if="store.error" class="packs-tab__error" role="alert">{{ store.error }}</p>
		<div v-if="store.loading && !store.packs.length" class="packs-tab__empty">{{ __("Loading…") }}</div>
		<div v-else-if="!store.packs.length" class="packs-tab__empty">
			{{ repo || kind ? __("No packs match these filters.") : __("No packs yet. Sync a repo to see its packs.") }}
		</div>
		<div v-else class="packs-tab__grid">
			<PackCard
				v-for="pack in store.packs"
				:key="pack.name"
				:pack="pack"
				:repo-title="repoTitle(pack.repo)"
				@open="(name) => emit('open', name)"
			/>
		</div>

		<AddRepoDialog :open="showAdd" :busy="adding" @add="addRepo" @cancel="showAdd = false" />
		<ConfirmDialog
			:open="Boolean(removing)"
			:title="__('Remove this repo?')"
			:message="__('Its packs leave the list. Packs you installed from it must be uninstalled first.')"
			:confirm-label="__('Remove')"
			destructive
			@confirm="removeRepo"
			@cancel="removing = ''"
		/>
	</div>
</template>

<script setup>
import { onMounted, ref, watch } from "vue";
import { Button } from "frappe-ui";
import { useMarketplaceStore } from "@/stores/marketplaceStore";
import { useToast } from "@/composables/useToast";
import { __ } from "@/utils/i18n";
import ConfirmDialog from "@/components/settings/connections/ConfirmDialog.vue";
import AddRepoDialog from "./AddRepoDialog.vue";
import PackCard from "./PackCard.vue";
import ReposPanel from "./ReposPanel.vue";
import SkippedPacksNotice from "./SkippedPacksNotice.vue";

const emit = defineEmits(["open"]);

const KINDS = [
	{ value: "skills", label: __("Skills") },
	{ value: "prompts", label: __("Prompts") },
	{ value: "pages", label: __("Pages") },
];

const store = useMarketplaceStore();
const { showError, showSuccess } = useToast();

const repo = ref(store.filters.repo);
const kind = ref(store.filters.kind);
const showRepos = ref(false);
const showAdd = ref(false);
const adding = ref(false);
const removing = ref("");
const syncing = ref("");

onMounted(() => {
	store.loadRepos();
	store.loadPacks({ repo: repo.value, kind: kind.value });
	store.loadSkipped();
});
watch([repo, kind], ([r, k]) => store.loadPacks({ repo: r, kind: k }));

const repoTitle = (name) => store.repos.find((r) => r.name === name)?.title || "";
const errorText = (err) => err?.userMessage || err?.message || __("Something went wrong. Please try again.");

async function addRepo({ url, ref: ref_ }) {
	adding.value = true;
	try {
		await store.addRepo(url, ref_);
		showAdd.value = false;
		showSuccess(__("Repo added"));
	} catch (err) {
		showError(errorText(err));
	} finally {
		adding.value = false;
	}
}

async function removeRepo() {
	const name = removing.value;
	removing.value = "";
	try {
		await store.removeRepo(name);
	} catch (err) {
		showError(errorText(err));
	}
}

async function sync(name) {
	syncing.value = name;
	try {
		await store.syncNow(name);
	} catch (err) {
		showError(errorText(err));
	} finally {
		syncing.value = "";
	}
}

async function setAutoUpdate(name, on) {
	try {
		await store.setAutoUpdate(name, on);
	} catch (err) {
		showError(errorText(err));
	}
}
</script>

<style scoped>
.packs-tab {
	display: flex;
	flex-direction: column;
	gap: 12px;
}
.packs-tab__head {
	display: flex;
	flex-wrap: wrap;
	align-items: flex-end;
	justify-content: space-between;
	gap: 10px;
}
.packs-tab__filters {
	display: flex;
	flex-wrap: wrap;
	gap: 10px;
}
.packs-tab__filter {
	display: flex;
	flex-direction: column;
	gap: 2px;
	font-size: 12px;
	color: var(--ql-text-muted);
}
.packs-tab__filter select {
	min-width: 140px;
	padding: 5px 8px;
	font-size: 13px;
	color: var(--ql-text);
	background: var(--ql-surface);
	border: 1px solid var(--ql-border);
	border-radius: var(--ql-radius-sm);
}
.packs-tab__grid {
	display: grid;
	grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
	gap: 12px;
}
.packs-tab__empty {
	padding: 48px 16px;
	text-align: center;
	color: var(--ql-text-muted);
}
.packs-tab__error {
	margin: 0;
	color: var(--ql-danger);
}
@media (max-width: 480px) {
	.packs-tab__grid {
		grid-template-columns: 1fr;
	}
	.packs-tab__filter,
	.packs-tab__filter select {
		flex: 1 1 100%;
		min-width: 0;
	}
	.packs-tab__filters {
		width: 100%;
	}
}
</style>
