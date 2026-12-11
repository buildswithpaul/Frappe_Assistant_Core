<template>
	<div class="packs-tab">
		<div class="packs-tab__main">
			<PacksToolbar
				v-model:kind="kind"
				v-model:repo="repo"
				v-model:category="category"
				:repos="store.repos"
				:categories="categories"
				:count="store.loading && !store.packs.length ? null : visiblePacks.length"
			/>

			<SkippedPacksNotice
				v-if="store.skipped.length"
				:notices="store.skipped"
				@open="(name) => emit('open', name)"
			/>

			<p v-if="store.error" class="packs-tab__error" role="alert">{{ store.error }}</p>

			<div v-if="store.loading && !store.packs.length" class="packs-tab__grid" aria-busy="true">
				<div v-for="n in 3" :key="n" class="packs-tab__placeholder" />
			</div>
			<PacksEmpty
				v-else-if="!visiblePacks.length"
				:filtered="Boolean(repo || kind || category)"
				:sync-failed="store.repos.some((r) => r.sync_error)"
				@clear="clearFilters"
				@add-repo="showAdd = true"
			/>
			<div v-else class="packs-tab__grid">
				<PackCard
					v-for="pack in visiblePacks"
					:key="pack.name"
					:pack="pack"
					:repo-title="repoTitle(pack.repo)"
					@open="(name) => emit('open', name)"
				/>
			</div>
		</div>

		<ReposPanel
			:repos="store.repos"
			:busy="syncing"
			@add="showAdd = true"
			@remove="(name) => (removing = name)"
			@sync="sync"
			@auto-update="setAutoUpdate"
		/>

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
import { computed, onMounted, ref, watch } from "vue";
import { useMarketplaceStore } from "@/stores/marketplaceStore";
import { useToast } from "@/composables/useToast";
import { __ } from "@/utils/i18n";
import ConfirmDialog from "@/components/settings/connections/ConfirmDialog.vue";
import AddRepoDialog from "./AddRepoDialog.vue";
import PackCard from "./PackCard.vue";
import PacksEmpty from "./PacksEmpty.vue";
import PacksToolbar from "./PacksToolbar.vue";
import ReposPanel from "./ReposPanel.vue";
import SkippedPacksNotice from "./SkippedPacksNotice.vue";

const emit = defineEmits(["open"]);

const store = useMarketplaceStore();
const { showError, showSuccess } = useToast();

const repo = ref(store.filters.repo);
const kind = ref(store.filters.kind);
// Filtered here, not by the server, so the menu can offer every category the loaded packs carry.
const category = ref(store.filters.category);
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
watch(category, (value) => (store.filters.category = value));

// The picked category stays on offer when a repo or kind filter leaves no pack in it.
const categories = computed(() =>
	[...new Set([...store.packs.map((p) => p.category), category.value].filter(Boolean))].sort((a, b) =>
		a.localeCompare(b),
	),
);
const visiblePacks = computed(() =>
	category.value ? store.packs.filter((p) => p.category === category.value) : store.packs,
);

const repoTitle = (name) => store.repos.find((r) => r.name === name)?.title || "";
const errorText = (err) => err?.userMessage || err?.message || __("Something went wrong. Please try again.");

function clearFilters() {
	repo.value = null;
	kind.value = null;
	category.value = null;
}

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
/* Connections' layout: the list, and from 1100px a 320px column beside it for the repos. */
.packs-tab {
	display: grid;
	grid-template-columns: minmax(0, 1fr);
	gap: var(--ql-space-6);
	align-items: start;
}

.packs-tab__main {
	display: flex;
	flex-direction: column;
	gap: var(--ql-space-4);
	min-width: 0;
}

.packs-tab__grid {
	display: grid;
	grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
	gap: var(--ql-space-3);
}

.packs-tab__placeholder {
	height: 132px;
	border: 1px solid var(--ql-border);
	border-radius: 14px;
	background: var(--ql-subtle);
	animation: packs-tab-pulse 1.4s ease-in-out infinite;
}

.packs-tab__error {
	margin: 0;
	font-size: 13px;
	color: var(--ql-danger);
}

@keyframes packs-tab-pulse {
	50% {
		opacity: 0.55;
	}
}

@media (prefers-reduced-motion: reduce) {
	.packs-tab__placeholder {
		animation: none;
	}
}

@media (min-width: 1100px) {
	.packs-tab {
		grid-template-columns: minmax(0, 1fr) 320px;
	}
}

@media (max-width: 480px) {
	.packs-tab__grid {
		grid-template-columns: minmax(0, 1fr);
	}
}
</style>
