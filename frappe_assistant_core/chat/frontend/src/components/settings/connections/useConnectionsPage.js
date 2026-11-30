import { computed, onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import api from "@/api/client";
import { useToast } from "@/composables/useToast";
import { useConnectionsStore } from "@/stores/connectionsStore";
import { useTemplateStore } from "@/stores/templateStore";
import { __ } from "@/utils/i18n";
import { isEnabled } from "./detail/connectionStatus";

/**
 * Orchestration for Settings → Connections: loading, row actions, the add
 * wizard and the edit form. The list itself lives in connectionsStore so the
 * detail view and the chat pickers see the same rows.
 */
export function useConnectionsPage() {
	const { showError, showSuccess } = useToast();
	const store = useConnectionsStore();
	const templateStore = useTemplateStore();
	const route = useRoute();
	const router = useRouter();

	const wizardOpen = ref(false);
	const wizardHandle = ref("");
	const wizardReauth = ref("");

	// A ?connect= sign-in that belongs to a catalog connector reopens its drawer.
	const drawerHandle = ref("");
	const drawerConnector = ref("");

	const busy = ref(null);
	const removeTarget = ref(null);
	// A connector group's remove-all: asked once, then each row is removed.
	const removeGroup = ref(null);

	const formOpen = ref(false);
	const editingConnection = ref(null);
	const formSaving = ref(false);

	const connections = computed(() => store.connections);
	const arUnreachable = computed(() => store.arUnreachable);
	// A failed load is not an empty list: telling a user "no connections" after
	// a 500 hides that the page never actually asked AR for the truth.
	const loadError = computed(() => Boolean(store.loadError));
	const loading = computed(() => !store.loaded && !store.loadError);
	const retrying = computed(() => store.loading);
	const connectedNames = computed(() => connections.value.map((c) => c.server_name));

	// Says something only when there is something to say. "All working" is worth
	// one glance; a count of what needs the user is worth acting on.
	const summary = computed(() => {
		const total = connections.value.length;
		if (!total) return __("What this assistant can reach");
		const unwell = connections.value.filter(
			(c) => c.status === "Error" || c.status === "Token Expired"
		).length;
		if (total === 1) {
			return unwell
				? __("1 connection · {0} needs attention", [unwell])
				: __("1 connection · all working");
		}
		return unwell
			? __("{0} connections · {1} needs attention", [total, unwell])
			: __("{0} connections · all working", [total]);
	});

	// ConnectionForm rejects any name in this list as a duplicate with no
	// self-exclusion of its own — when editing, the connection's own current
	// name must be left out or every no-rename save falsely reads as a dupe.
	const existingNames = computed(() => {
		const names = connectedNames.value;
		if (!editingConnection.value) return names;
		return names.filter((name) => name !== editingConnection.value.server_name);
	});

	// busy holds one server name, or every name of a group being removed.
	const isBusy = (serverName) =>
		Array.isArray(busy.value) ? busy.value.includes(serverName) : busy.value === serverName;

	async function reload() {
		await store.load({ force: true });
		if (store.loadError) showError(store.loadError);
	}

	// The / menu, the welcome nudge and the Prompts tab read templateStore; a
	// connection added, reconnected, switched or removed changes which servers'
	// prompts it holds (the server drops its cached catalog on the same change).
	function refreshTemplates() {
		templateStore.loadTemplates();
	}

	async function testConnection(serverName) {
		busy.value = serverName;
		try {
			const result = await api.connections.test(serverName);
			if (result?.success) {
				const count = result.tool_count ?? (result.tools || []).length;
				showSuccess(
					count === 1
						? __("Reached {0} — 1 tool available.", [serverName])
						: __("Reached {0} — {1} tools available.", [serverName, count])
				);
				// The probe also records the server's capability snapshot in AR, so
				// the card's counts change even when the status does not.
				await reload();
			} else if (result?.needs_reauth) {
				// AR has just marked the row as expired, so reloading is what puts
				// the Reconnect button on screen.
				showError(__("{0} needs reconnecting — its access has expired.", [serverName]));
				await reload();
			} else {
				showError(result?.error || __("Couldn't reach {0}.", [serverName]));
			}
		} catch (err) {
			showError(err?.message || __("Couldn't reach {0}.", [serverName]));
		} finally {
			busy.value = null;
		}
	}

	async function toggleEnabled(serverName) {
		const connection = store.byName(serverName);
		if (!connection) return;
		busy.value = serverName;
		try {
			await api.connections.setEnabled(serverName, !isEnabled(connection));
			refreshTemplates();
			await reload();
		} catch (err) {
			showError(err?.message || __("Couldn't update {0}.", [serverName]));
		} finally {
			busy.value = null;
		}
	}

	function requestRemove(serverName) {
		removeTarget.value = serverName;
	}

	function requestRemoveGroup(title, serverNames) {
		removeGroup.value = { title, serverNames };
	}

	function cancelRemove() {
		removeTarget.value = null;
		removeGroup.value = null;
	}

	// Every row is attempted even after one fails, so a single bad row does not
	// strand the rest; AR deletes the grant when its last row goes.
	async function confirmRemoveGroup() {
		const { title, serverNames } = removeGroup.value;
		removeGroup.value = null;
		busy.value = serverNames;
		let removed = 0;
		let firstError = "";
		for (const name of serverNames) {
			try {
				await api.connections.remove(name);
				removed += 1;
			} catch (err) {
				firstError ||= `${name}: ${err?.message || __("couldn't be removed")}`;
			}
		}
		try {
			if (removed === serverNames.length) {
				showSuccess(__("Removed {0}.", [title]));
			} else {
				showError(
					`${__("Removed {0} of {1} {2} apps.", [removed, serverNames.length, title])} ${firstError}`
				);
			}
			return removed === serverNames.length;
		} finally {
			// Some rows may have gone, so the list is re-read either way.
			if (removed) refreshTemplates();
			await reload();
			busy.value = null;
		}
	}

	async function confirmRemove() {
		if (removeGroup.value) return confirmRemoveGroup();
		const serverName = removeTarget.value;
		if (!serverName) return false;
		removeTarget.value = null;
		busy.value = serverName;
		try {
			await api.connections.remove(serverName);
			showSuccess(__("Removed {0}.", [serverName]));
			refreshTemplates();
			await reload();
			return true;
		} catch (err) {
			showError(err?.message || __("Couldn't remove {0}.", [serverName]));
			return false;
		} finally {
			busy.value = null;
		}
	}

	function closeForm() {
		formOpen.value = false;
		editingConnection.value = null;
	}

	// The wizard owns ADD; ConnectionForm keeps EDIT.
	function openWizard() {
		closeForm();
		wizardHandle.value = "";
		wizardReauth.value = "";
		wizardOpen.value = true;
	}

	// A reconnect passes no URL. begin_mcp_reauth reads the endpoint off the row
	// being re-authorized, so the wizard cannot retarget an existing connection
	// at a different server, and the user is never asked to retype a URL they
	// already registered.
	function openReconnect(serverName) {
		closeForm();
		wizardHandle.value = "";
		wizardReauth.value = serverName;
		wizardOpen.value = true;
	}

	function closeWizard() {
		wizardOpen.value = false;
		wizardHandle.value = "";
		wizardReauth.value = "";
	}

	async function onWizardAdded() {
		closeWizard();
		refreshTemplates();
		await reload();
	}

	function onConnectorAdded(serverNames) {
		refreshTemplates();
		const count = serverNames?.length || 0;
		if (count > 1) showSuccess(__("Added {0} apps.", [count]));
		else showSuccess(count === 1 ? __("Added 1 app.") : __("Connected."));
	}

	// The session says which flow started it: a connector's sign-in goes back
	// to its drawer, anything else (or a session that can't be read) to the
	// wizard, which reports the problem itself.
	async function routeConnectHandle(handle) {
		let session = null;
		try {
			session = await api.connections.getConnectSession(handle);
		} catch {
			// The wizard re-reads the session and shows why it failed.
		}
		if (session?.connector) {
			drawerConnector.value = session.connector;
			drawerHandle.value = handle;
			return;
		}
		wizardHandle.value = handle;
		wizardReauth.value = "";
		wizardOpen.value = true;
	}

	function openEditForm(serverName) {
		const connection = store.byName(serverName);
		if (!connection) return;
		editingConnection.value = connection;
		formOpen.value = true;
	}

	async function saveConnection(payload) {
		formSaving.value = true;
		try {
			// AR treats a blank api_key as "leave the existing one alone" — the
			// same call covers both create and edit, no branching needed here.
			await api.connections.add(payload);
			showSuccess(editingConnection.value ? __("Connection updated.") : __("Connection added."));
			closeForm();
			await reload();
		} catch (err) {
			showError(err?.message || __("Couldn't save that connection."));
		} finally {
			formSaving.value = false;
		}
	}

	// Params carry the raw name: vue-router encodes it, so "R&D / Notion" reaches
	// the URL as one segment and the detail view reads it back decoded.
	function openDetail(serverName) {
		router.push({ name: "SettingsConnection", params: { server: serverName } });
	}

	onMounted(async () => {
		// The store may already hold the list from another page; a failed first
		// load is retried here rather than left stuck on the error.
		await store.load();
		if (store.loadError) showError(store.loadError);
		const handle = route.query.connect;
		if (!handle) return;
		// Reconstruct the modal the OAuth round trip left behind, then drop the
		// param: left in place, a refresh would resume a session already spent.
		// Awaited, so a view change the resumed drawer makes builds on the cleaned query.
		const { connect, ...rest } = route.query;
		await router.replace({ query: rest });
		await routeConnectHandle(String(handle));
	});

	return {
		store,
		connections,
		arUnreachable,
		loadError,
		loading,
		retrying,
		summary,
		busy,
		isBusy,
		connectedNames,
		existingNames,
		removeTarget,
		removeGroup,
		requestRemoveGroup,
		formOpen,
		editingConnection,
		formSaving,
		wizardOpen,
		wizardHandle,
		wizardReauth,
		drawerHandle,
		drawerConnector,
		onConnectorAdded,
		reload,
		testConnection,
		toggleEnabled,
		requestRemove,
		cancelRemove,
		confirmRemove,
		openWizard,
		openReconnect,
		closeWizard,
		onWizardAdded,
		openEditForm,
		closeForm,
		saveConnection,
		openDetail,
	};
}
