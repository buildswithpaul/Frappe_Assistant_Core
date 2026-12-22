<template>
	<div :class="['connections-settings', FUI_SCOPE]">
		<ConnectionsHeader
			v-model:query="query"
			:view="view"
			:connected-count="loading || loadError || arUnreachable ? null : connections.length"
			:browse-available="browseAvailable"
			@update:view="setView"
			@connect-url="openWizard"
		/>

		<!-- Flow is this site's own, not an app to connect, so it stands above both views.
		     v-show: the row is what asks for Flow's status, so it has to be mounted to find out. -->
		<section v-show="flowListed" class="connections-section" data-test="on-this-site">
			<h3 class="connections-section__title">{{ __("On this site") }}</h3>
			<FlowConnectionRow />
		</section>

		<div v-show="view === 'connected'" class="connections-columns" data-test="connected-view" data-layout="columns">
			<div class="connections-main">
				<ConnectionForm
					v-if="formOpen"
					:key="editingConnection?.server_name ?? 'new'"
					:existing-names="existingNames"
					:initial="editingConnection"
					:saving="formSaving"
					@save="saveConnection"
					@cancel="closeForm"
				/>

				<section class="connections-section">
					<h3 v-if="flowListed" class="connections-section__title">{{ __("Your apps") }}</h3>
					<ConnectedList
						:entries="entries"
						:connectors="store.connectors"
						:loading="loading"
						:load-error="loadError"
						:retrying="retrying"
						:ar-unreachable="arUnreachable"
						:browse-available="browseAvailable"
						:is-busy="isBusy"
						@open="openDetail"
						@test="testConnection"
						@toggle="toggleEnabled"
						@remove="requestRemove"
						@edit="openEditForm"
						@reconnect="openReconnect"
						@add="addToConnector"
						@remove-group="requestRemoveGroup"
						@browse="setView('browse')"
						@retry="reload"
					/>
				</section>

				<!-- Without a directory, the custom tile is the only way to add a connection. -->
				<CustomUrlTile v-if="store.catalogSupported === false" class="connections-custom" @open="openWizard" />
			</div>

			<ConnectedOverview
				:entries="entries"
				:ready="!loading && !loadError && !arUnreachable"
				:endpoint-url="userStore.mcpEndpointUrl"
				@fine-tune="router.push({ name: 'settings-tools' })"
			/>
		</div>

		<!-- Mounted while the catalog's answer is pending, since it is what asks. -->
		<div v-if="store.catalogSupported !== false" v-show="view === 'browse'" data-test="browse-view">
			<ConnectorCatalog :query="query" @open-app="openApp" @custom="openWizard" />
		</div>

		<!-- Page level, so it outlives a tab switch and a resumed sign-in can open it unasked. -->
		<ConnectorDrawer
			v-if="addPanel"
			:key="addPanel.handle || `${addPanel.connector.slug}:${addPanel.chosenAppKey ?? ''}`"
			:connector="panelConnector"
			:handle="addPanel.handle || ''"
			:chosen-app-key="addPanel.chosenAppKey"
			@added="onConnectorAdded"
			@start-chat="startConversation"
			@close="closeAddPanel"
		/>

		<ConnectWizard
			v-if="wizardOpen"
			:key="wizardHandle || wizardReauth || 'new'"
			:existing-names="connectedNames"
			:initial-handle="wizardHandle"
			:reauth-server-name="wizardReauth"
			@added="onWizardAdded"
			@close="closeWizard"
		/>

		<ConfirmDialog
			:open="Boolean(removeTarget || removeGroup)"
			:title="removeGroup ? __('Remove {0}?', [removeGroup.title]) : __('Remove this connection?')"
			:message="removeMessage"
			:confirm-label="__('Remove')"
			destructive
			@confirm="confirmRemove"
			@cancel="cancelRemove"
		/>
	</div>
</template>

<script setup>
import { computed, ref, watch } from "vue";
import { useRouter } from "vue-router";
import { FUI_SCOPE } from "@/constants/frappeUiScope";
import { __ } from "@/utils/i18n";
import { useFlowStatus } from "@/composables/useFlowStatus";
import { useUserStore } from "@/stores/userStore";
import ConnectionsHeader from "./connections/ConnectionsHeader.vue";
import ConnectedList from "./connections/ConnectedList.vue";
import ConnectedOverview from "./connections/ConnectedOverview.vue";
import FlowConnectionRow from "./connections/FlowConnectionRow.vue";
import ConnectionForm from "./connections/ConnectionForm.vue";
import ConnectWizard from "./connections/ConnectWizard.vue";
import ConfirmDialog from "./connections/ConfirmDialog.vue";
import ConnectorCatalog from "./connections/catalog/ConnectorCatalog.vue";
import ConnectorDrawer from "./connections/catalog/ConnectorDrawer.vue";
import CustomUrlTile from "./connections/catalog/CustomUrlTile.vue";
import { groupConnections } from "./connections/connectorGroups";
import { useConnectionsPage } from "./connections/useConnectionsPage";
import { useConnectionsView } from "./connections/useConnectionsView";

// The root carries the page's frappe-ui scope: its components, and the FAC markup between them,
// take frappe-ui's base rules from here. DrawerShell stays in place (position: fixed, not
// teleported) and carries the scope itself; overlays opened from the page use the page's portal host.

const router = useRouter();
const userStore = useUserStore();
// The row asks Flow's status; this only decides whether the headings and their section show.
const { hasFlow } = useFlowStatus();
const flowListed = computed(() => userStore.isAdmin && hasFlow.value);
const {
	connections,
	arUnreachable,
	loadError,
	loading,
	retrying,
	isBusy,
	connectedNames,
	existingNames,
	removeTarget,
	removeGroup,
	requestRemoveGroup,
	store,
	formOpen,
	editingConnection,
	formSaving,
	wizardOpen,
	wizardHandle,
	wizardReauth,
	addPanel,
	panelConnector,
	openAddPanel,
	closeAddPanel,
	openApp,
	onConnectorAdded,
	startConversation,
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
} = useConnectionsPage();
const { view, setView, browseAvailable } = useConnectionsView();

// The directory's search, typed in the header and read by the catalog.
const query = ref("");

// A connector's OAuth return lands on Browse, where its sign-in began.
watch(
	() => addPanel.value?.handle,
	(handle) => {
		if (handle) setView("browse");
	}
);

// The catalog (loaded once by ConnectorCatalog into the store) supplies each
// group's icon and title; a retired connector falls back to its slug.
const entries = computed(() => groupConnections(connections.value, store.connectors));

// A group's Add an app opens its connector's panel with no app chosen: the person picks there.
function addToConnector(slug) {
	const connector = store.connectors.find((c) => c.slug === slug);
	if (connector) openAddPanel({ connector });
}

const removeMessage = computed(() => {
	if (removeGroup.value) {
		const { title, serverNames } = removeGroup.value;
		return __(
			"This removes {0} and its {1} connected apps, with their stored credentials. You'll need to connect it again to use it.",
			[title, serverNames.length]
		);
	}
	return removeTarget.value
		? __("This removes {0} and its stored credentials. You'll need to add it again to reconnect.", [
				removeTarget.value,
			])
		: "";
});
</script>

<style scoped>
.connections-settings {
	display: flex;
	flex-direction: column;
	gap: var(--ql-space-6);
	width: 100%;
	padding: var(--ql-space-6);
}

.connections-columns {
	display: grid;
	grid-template-columns: minmax(0, 1fr);
	gap: var(--ql-space-6);
	align-items: start;
}

.connections-main {
	display: flex;
	flex-direction: column;
	gap: var(--ql-space-6);
	min-width: 0;
}

.connections-section {
	display: flex;
	flex-direction: column;
	gap: var(--ql-space-3);
}

.connections-section__title {
	margin: 0;
	font-size: 0.875rem;
	font-weight: 600;
	color: var(--ql-text-secondary);
}

.connections-custom {
	align-self: flex-start;
	width: min(100%, 20rem);
}

/* Below 1100px the overview follows the list; from there it sits beside it. */
@media (min-width: 1100px) {
	.connections-columns {
		grid-template-columns: minmax(0, 1fr) 320px;
	}
}

@media (max-width: 640px) {
	.connections-settings {
		padding: var(--ql-space-4);
	}
}
</style>
