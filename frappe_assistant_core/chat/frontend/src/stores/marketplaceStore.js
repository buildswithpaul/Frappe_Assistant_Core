import { defineStore } from "pinia";
import { ref } from "vue";
import { api } from "@/api/client";
import { __ } from "@/utils/i18n";
import { logger } from "@/utils/logger";

// The Marketplace's packs and repos (System Manager only). Every write reloads what it changed.
export const useMarketplaceStore = defineStore("marketplace", () => {
	const repos = ref([]);
	const packs = ref([]);
	// Packs from FAC Cloud the upgrade could not install for want of a requirement.
	const skipped = ref([]);
	const loading = ref(false);
	const error = ref(null);
	const filters = ref({ repo: null, kind: null, category: null });
	// The preview each install, update or rollback was confirmed from, by pack or installed name.
	const installPreviews = {};
	const movePreviews = {};

	const message = (err) => err?.userMessage || err?.message || __("Something went wrong. Please try again.");

	async function loadRepos() {
		try {
			repos.value = (await api.marketplace.listRepos()) || [];
		} catch (err) {
			logger.error("Failed to load marketplace repos", err);
			error.value = message(err);
		}
	}

	async function loadPacks({ repo = filters.value.repo, kind = filters.value.kind } = {}) {
		filters.value = { ...filters.value, repo, kind };
		loading.value = true;
		try {
			packs.value = (await api.marketplace.listPacks({ repo, kind })) || [];
			error.value = null;
		} catch (err) {
			logger.error("Failed to load marketplace packs", err);
			error.value = message(err);
		} finally {
			loading.value = false;
		}
	}

	async function loadSkipped() {
		try {
			skipped.value = (await api.marketplace.skippedArPacks()) || [];
		} catch (err) {
			logger.error("Failed to load the packs FAC Cloud could not install", err);
		}
	}

	const reloadAll = () => Promise.all([loadRepos(), loadPacks()]);

	async function addRepo(url, ref_) {
		const result = await api.marketplace.addRepo(url, ref_);
		await reloadAll();
		return result;
	}

	async function removeRepo(name) {
		await api.marketplace.removeRepo(name);
		await reloadAll();
	}

	async function setAutoUpdate(name, on) {
		await api.marketplace.setAutoUpdate(name, on);
		await loadRepos();
	}

	async function syncNow(name) {
		const result = await api.marketplace.syncNow(name);
		await reloadAll();
		return result;
	}

	async function previewInstall(pack) {
		const preview = await api.marketplace.previewInstall(pack);
		installPreviews[pack] = preview;
		return preview;
	}

	async function install(pack, pageRoles) {
		const preview = installPreviews[pack];
		if (!preview) throw new Error(__("Review the pack before you install it."));
		const result = await api.marketplace.installPack(pack, preview.commit, pageRoles || {});
		await Promise.all([loadPacks(), loadSkipped()]);
		return result;
	}

	async function previewUpdate(installed) {
		movePreviews[installed] = await api.marketplace.previewUpdate(installed);
		return movePreviews[installed];
	}

	async function previewRollback(installed) {
		movePreviews[installed] = await api.marketplace.previewRollback(installed);
		return movePreviews[installed];
	}

	// The dialog that showed the preview is the confirmation, widening or not: passing its commit
	// also refuses a pack that moved on after the admin read it.
	async function move(call, installed) {
		const preview = movePreviews[installed];
		if (!preview) throw new Error(__("Review the change before you apply it."));
		const result = await call(installed, preview.to_commit);
		delete movePreviews[installed];
		await loadPacks();
		return result;
	}

	const update = (installed) => move(api.marketplace.updatePack, installed);
	const rollback = (installed) => move(api.marketplace.rollbackPack, installed);

	async function uninstall(installed) {
		const deleted = await api.marketplace.uninstallPack(installed);
		await loadPacks();
		return deleted;
	}

	// What the site runs from an installed pack, which can differ from the catalogue's version.
	const installedContents = (installed) => api.marketplace.installedPack(installed);

	const makeLocalCopy = (doctype, name) => api.marketplace.makeLocalCopy(doctype, name);

	return {
		repos,
		packs,
		skipped,
		loading,
		error,
		filters,
		loadRepos,
		loadPacks,
		loadSkipped,
		addRepo,
		removeRepo,
		setAutoUpdate,
		syncNow,
		previewInstall,
		install,
		previewUpdate,
		previewRollback,
		update,
		rollback,
		uninstall,
		installedContents,
		makeLocalCopy,
	};
});
