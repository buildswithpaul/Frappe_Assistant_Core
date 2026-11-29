import { computed, onScopeDispose, ref } from "vue";
import api from "@/api/client";
import { useToast } from "@/composables/useToast";
import { useConnectionsStore } from "@/stores/connectionsStore";
import { __ } from "@/utils/i18n";
import { deriveAccess } from "./accessLevel";
import { isBackgroundTool } from "./backgroundTools";
import { needsReauth } from "./connectionStatus";

const SAVED_NOTE_MS = 3000;

// A connection's tools and their stored settings, read from AR and written back
// one change at a time. The access level is always derived from what is stored.
export function useToolSettings(getConnection, { onSaved } = {}) {
	const { showError } = useToast();
	const store = useConnectionsStore();

	const loading = ref(true);
	const reauthNeeded = ref(false);
	const errorMessage = ref("");
	const tools = ref([]);
	// Every stored preference of the user, keyed by the name the MODEL sees.
	const storedPreferences = ref({});
	const blocked = ref(new Set(getConnection().blocked_tools || []));
	const saving = ref(false);
	const saveNote = ref("");
	let saveNoteTimer = null;

	// "Saved" is a passing confirmation, not a status that stays.
	function showSaved() {
		clearTimeout(saveNoteTimer);
		saveNote.value = __("Saved");
		saveNoteTimer = setTimeout(() => {
			saveNote.value = "";
		}, SAVED_NOTE_MS);
	}

	onScopeDispose(() => clearTimeout(saveNoteTimer));

	const managed = computed(() => Boolean(getConnection().managed));

	// `prefix_for` in AR leaves the managed connection's tools bare and prefixes
	// everything else with the slug; preferences are stored under that name.
	function modelName(name) {
		const { slug } = getConnection();
		return managed.value || !slug ? name : `${slug}_${name}`;
	}

	const preferences = computed(() => {
		const byTool = {};
		tools.value.forEach(({ name }) => {
			const value = storedPreferences.value[modelName(name)];
			if (value) byTool[name] = value;
		});
		return byTool;
	});

	const access = computed(() =>
		deriveAccess({ tools: tools.value, preferences: preferences.value, blocked: blocked.value })
	);

	const supportsBackground = computed(() => tools.value.some((tool) => tool.background));

	async function fetchPreferences({ strict }) {
		try {
			const prefs = await api.tools.listPreferences();
			return prefs?.preferences || {};
		} catch (err) {
			// On first load an unreadable store is no reason to refuse the panel. After a
			// failed save it is: falling back to defaults would show a state not stored.
			if (strict) throw err;
			return {};
		}
	}

	async function loadTools({ strict = false } = {}) {
		const connection = getConnection();
		const name = connection.server_name;
		// AR already flagged this connection: a probe cannot succeed.
		if (needsReauth(connection)) {
			reauthNeeded.value = true;
			return;
		}
		const result = await api.connections.test(name);
		if (result?.needs_reauth) {
			// The probe made AR mark the row expired; refresh so the header offers
			// Reconnect too.
			reauthNeeded.value = true;
			try {
				await store.load({ force: true });
			} catch {
				// The prompt is already right; a failed refresh only leaves the header stale.
			}
			return;
		}
		if (!result?.success) {
			errorMessage.value = result?.error || __("Couldn't load tools for {0}.", [name]);
			return;
		}
		// Shape: AR test_mcp_server `tool_details` ({ name, description, read_only,
		// execution }); `tools` holds only names, for an AR older than the details.
		const details = result.tool_details?.length
			? result.tool_details
			: (result.tools || []).map((toolName) => ({ name: toolName }));
		tools.value = details.map((tool) => ({
			name: tool.name,
			description: tool.description || "",
			read_only: Boolean(tool.read_only),
			background: isBackgroundTool(tool),
		}));
		storedPreferences.value = await fetchPreferences({ strict });
	}

	async function refresh() {
		loading.value = true;
		reauthNeeded.value = false;
		errorMessage.value = "";
		blocked.value = new Set(getConnection().blocked_tools || []);
		try {
			await loadTools();
		} catch (err) {
			errorMessage.value =
				err?.message || __("Couldn't load tools for {0}.", [getConnection().server_name]);
		} finally {
			loading.value = false;
		}
	}

	// After a failed save nothing local can be trusted: re-read all three stores.
	// If that fails too the controls give way to an error rather than a guess.
	async function reloadFromServer() {
		try {
			await store.load({ force: true });
			if (store.loadError) throw new Error(store.loadError);
			const row = store.byName(getConnection().server_name);
			blocked.value = new Set(row?.blocked_tools || []);
			await loadTools({ strict: true });
		} catch (err) {
			errorMessage.value =
				err?.message || __("Couldn't load tools for {0}.", [getConnection().server_name]);
		}
	}

	// `writes` is { blocked: string[] | null, preferences: { bareName: value } }.
	// Visibility first: it decides what the assistant is shown at all, so a failed
	// preference write leaves the safer half applied.
	async function apply(writes) {
		const server = getConnection().server_name;
		saving.value = true;
		clearTimeout(saveNoteTimer);
		saveNote.value = "";
		try {
			if (writes.blocked) {
				await api.connections.setToolVisibility(server, writes.blocked);
				blocked.value = new Set(writes.blocked);
			}
			for (const [name, value] of Object.entries(writes.preferences)) {
				await api.tools.setPreference(modelName(name), value);
				storedPreferences.value = { ...storedPreferences.value, [modelName(name)]: value };
			}
			showSaved();
			onSaved?.();
		} catch (err) {
			showError(err?.message || __("Couldn't save tool permissions."));
			await reloadFromServer();
		} finally {
			saving.value = false;
		}
	}

	return {
		loading,
		reauthNeeded,
		errorMessage,
		tools,
		preferences,
		blocked,
		access,
		managed,
		saving,
		saveNote,
		supportsBackground,
		refresh,
		apply,
	};
}
