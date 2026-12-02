<template>
	<div class="connections-settings">
		<header class="connections-heading">
			<p class="connections-stat">{{ summary }}</p>
		</header>

		<ConnectionsViewSwitch
			v-if="browseAvailable"
			:model-value="view"
			:connected-count="loading || loadError ? null : connections.length"
			@update:model-value="setView"
		/>

		<div v-show="view === 'connected'" class="connections-view" data-test="connected-view">
			<ConnectionForm
				v-if="formOpen"
				:key="editingConnection?.server_name ?? 'new'"
				:existing-names="existingNames"
				:initial="editingConnection"
				:saving="formSaving"
				@save="saveConnection"
				@cancel="closeForm"
			/>

			<section class="connections-section" data-test="your-connections">
				<p v-if="loadError" class="connections-notice">
					{{ __("Couldn't load your connections.") }}
					<button type="button" class="connections-retry" :disabled="retrying" @click="reload">
						{{ retrying ? __("Loading…") : __("Try again") }}
					</button>
				</p>

				<template v-else>
					<p v-if="loading" class="connections-notice">{{ __("Loading…") }}</p>
					<p v-else-if="arUnreachable" class="connections-notice">
						{{
							__(
								"We couldn't reach your assistant runtime, so your connections are unavailable right now."
							)
						}}
					</p>

					<div v-else-if="!connections.length" class="connections-blank" data-test="connected-empty">
						<h3 class="connections-blank__title">{{ __("Nothing connected yet") }}</h3>
						<button
							v-if="browseAvailable"
							type="button"
							class="connections-blank__browse"
							data-test="empty-browse"
							@click="setView('browse')"
						>
							{{ __("Browse apps") }}
						</button>
						<!-- Without a directory, a pasted address is the only way in. -->
						<p v-else class="connections-blank__text">
							{{
								__(
									"Give the assistant a tool to work with — paste an MCP endpoint and it checks the address, handles the sign-in, and shows you what the tool can do before anything is saved."
								)
							}}
						</p>
					</div>

					<div v-else class="connections-ledger">
						<template v-for="entry in entries" :key="entry.key">
							<ConnectorGroup
								v-if="entry.kind === 'group'"
								:title="entry.title"
								:icon="entry.icon"
								:rows="entry.rows"
								:busy="entry.rows.some((row) => isBusy(row.server_name))"
								@reconnect="openReconnect"
								@remove="(names) => requestRemoveGroup(entry.title, names)"
							>
								<ConnectionCard
									v-for="connection in entry.rows"
									:key="connection.server_name"
									v-bind="cardBindings(connection)"
									:show-logo="false"
									compact
									v-on="cardHandlers"
								/>
							</ConnectorGroup>
							<ConnectionCard
								v-else
								v-bind="cardBindings(entry.row)"
								:icon="entry.icon"
								v-on="cardHandlers"
							/>
						</template>
					</div>
				</template>
			</section>

			<!-- Without a directory, the custom tile is the only way to add a connection. -->
			<CustomUrlTile v-if="store.catalogSupported === false" class="connections-custom" @open="openWizard" />

			<ExternalClientsPanel :endpoint-url="userStore.mcpEndpointUrl" />
		</div>

		<!-- Mounted while the catalog's answer is pending, since it is what asks. -->
		<div
			v-if="store.catalogSupported !== false"
			v-show="view === 'browse'"
			class="connections-view"
			data-test="browse-view"
		>
			<ConnectorCatalog @open-app="openApp" @custom="openWizard" />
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

		<ConfirmModal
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
import { computed, watch } from "vue";
import { __ } from "@/utils/i18n";
import { useUserStore } from "@/stores/userStore";
import ConnectionCard from "./connections/ConnectionCard.vue";
import ConnectorGroup from "./connections/ConnectorGroup.vue";
import ConnectionForm from "./connections/ConnectionForm.vue";
import ExternalClientsPanel from "./connections/ExternalClientsPanel.vue";
import ConnectWizard from "./connections/ConnectWizard.vue";
import ConnectorCatalog from "./connections/catalog/ConnectorCatalog.vue";
import ConnectorDrawer from "./connections/catalog/ConnectorDrawer.vue";
import CustomUrlTile from "./connections/catalog/CustomUrlTile.vue";
import ConnectionsViewSwitch from "./connections/ConnectionsViewSwitch.vue";
import ConfirmModal from "@/components/common/ConfirmModal.vue";
import { groupConnections } from "./connections/connectorGroups";
import { useConnectionsPage } from "./connections/useConnectionsPage";
import { useConnectionsView } from "./connections/useConnectionsView";

const userStore = useUserStore();
const {
	connections,
	arUnreachable,
	loadError,
	loading,
	retrying,
	summary,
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

const cardHandlers = {
	test: testConnection,
	toggle: toggleEnabled,
	remove: requestRemove,
	edit: openEditForm,
	open: openDetail,
	reconnect: openReconnect,
};

const cardBindings = (connection) => ({
	connection,
	busy: isBusy(connection.server_name),
});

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

.connections-view {
	display: flex;
	flex-direction: column;
	gap: var(--ql-space-6);
	min-width: 0;
}

.connections-custom {
	align-self: flex-start;
	width: min(100%, 20rem);
}

.connections-section {
	display: flex;
	flex-direction: column;
	gap: var(--ql-space-3);
}

.connections-heading {
	min-width: 0;
}

.connections-stat {
	margin: 3px 0 0;
	font-size: 12px;
	color: var(--ql-text-secondary);
}

/* One ruled panel, not a deck of cards: these are entries in a ledger of what
   the assistant can reach, and reading down them should feel continuous. */
.connections-ledger {
	border: 1px solid var(--ql-border);
	border-radius: var(--ql-radius-lg);
	overflow: hidden;
}

.connections-ledger > * + * {
	border-top: 1px solid var(--ql-border);
}

.connections-notice {
	margin: 0;
	font-size: 0.875rem;
	color: var(--ql-text-secondary);
}

.connections-blank {
	padding: var(--ql-space-12) var(--ql-space-6);
	border: 1px solid var(--ql-border);
	border-radius: var(--ql-radius-lg);
	background: var(--ql-surface);
	text-align: center;
}

.connections-blank__title {
	margin: 0;
	font-family: var(--ql-font-display, Georgia, "Source Serif 4", serif);
	font-size: 17px;
	color: var(--ql-text);
}

.connections-blank__text {
	max-width: 46ch;
	margin: var(--ql-space-2) auto 0;
	font-size: 0.8125rem;
	line-height: 1.6;
	color: var(--ql-text-secondary);
}

.connections-blank__browse {
	margin-top: var(--ql-space-4);
	padding: 8px 16px;
	border: 1px solid var(--ql-accent);
	border-radius: var(--ql-radius-sm);
	background: var(--ql-accent);
	font: inherit;
	font-size: 0.875rem;
	font-weight: 500;
	color: var(--ql-surface);
	cursor: pointer;
}

.connections-blank__browse:hover {
	background: var(--ql-accent-hover);
}

.connections-retry {
	margin-left: 0.375rem;
	padding: 0;
	background: none;
	border: none;
	font: inherit;
	color: var(--ql-accent);
	cursor: pointer;
	text-decoration: underline;
}

@media (max-width: 640px) {
	.connections-settings {
		padding: var(--ql-space-4);
	}
}
</style>
