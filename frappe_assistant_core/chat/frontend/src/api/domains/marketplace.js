import { baseCall, getCall } from "../_core";

const BASE = "frappe_assistant_core.marketplace.api";

export const marketplace = {
	listRepos: () => getCall(`${BASE}.list_repos`),
	addRepo: (url, ref) => baseCall(`${BASE}.add_repo`, { url, ref: ref || null }),
	removeRepo: (repo) => baseCall(`${BASE}.remove_repo`, { repo }),
	setAutoUpdate: (repo, enabled) => baseCall(`${BASE}.set_auto_update`, { repo, enabled: enabled ? 1 : 0 }),
	syncNow: (repo) => baseCall(`${BASE}.sync_now`, { repo }),

	listPacks: ({ repo = null, kind = null } = {}) => getCall(`${BASE}.list_packs`, { repo, kind }),
	skippedArPacks: () => getCall(`${BASE}.skipped_ar_packs`),
	previewInstall: (pack) => baseCall(`${BASE}.preview_install`, { pack }),
	installPack: (pack, expected_commit, page_roles) =>
		baseCall(`${BASE}.install_pack`, { pack, expected_commit, page_roles }),
	previewUpdate: (installed) => baseCall(`${BASE}.preview_update`, { installed }),
	previewRollback: (installed) => baseCall(`${BASE}.preview_rollback`, { installed }),
	updatePack: (installed, confirmed_commit) =>
		baseCall(`${BASE}.update_pack`, { installed, confirmed_commit }),
	rollbackPack: (installed, confirmed_commit) =>
		baseCall(`${BASE}.rollback_pack`, { installed, confirmed_commit }),
	installedPack: (installed) => getCall(`${BASE}.installed_pack`, { installed }),
	uninstallPack: (installed) => baseCall(`${BASE}.uninstall_pack`, { installed }),
	makeLocalCopy: (doctype, name) => baseCall(`${BASE}.make_local_copy`, { doctype, name }),
};
