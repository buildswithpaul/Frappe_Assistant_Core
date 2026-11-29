<template>
	<div class="connections-settings">
		<header class="connections-header">
			<div class="connections-heading">
				<h2 class="connections-title">Connections</h2>
				<p class="connections-stat">{{ summary }}</p>
			</div>
			<button
				v-if="!formOpen"
				type="button"
				class="connections-add"
				data-test="add-connection"
				@click="openWizard()"
			>
				Add a custom connection
			</button>
		</header>

		<ConnectionForm
			v-if="formOpen"
			:key="editingConnection?.server_name ?? 'new'"
			:existing-names="existingNames"
			:initial="editingConnection"
			:saving="formSaving"
			@save="saveConnection"
			@cancel="closeForm"
		/>

		<ConnectorCatalog
			:resume-handle="sheetHandle"
			:resume-connector="sheetConnector"
			@added="onConnectorAdded"
		/>

		<section class="connections-section" data-test="your-connections">
			<h3 class="connections-section__title">Your connections</h3>
			<p v-if="loadError" class="connections-notice">
				Couldn't load your connections.
				<button
						type="button"
						class="connections-retry"
						:disabled="retrying"
						@click="reload"
					>
						{{ retrying ? "Loading…" : "Try again" }}
					</button>
			</p>

			<template v-else>
				<p v-if="loading" class="connections-notice">Loading…</p>
				<p v-else-if="arUnreachable" class="connections-notice">
					We couldn't reach your assistant runtime, so your connections are unavailable
					right now.
				</p>

				<div v-else-if="!connections.length" class="connections-blank">
					<h3 class="connections-blank__title">Nothing connected yet</h3>
					<p class="connections-blank__text">
						Give the assistant a tool to work with — paste an MCP endpoint and it
						checks the address, handles the sign-in, and shows you what the tool
						can do before anything is saved.
					</p>
				</div>

				<div v-else class="connections-ledger">
					<ConnectionCard
						v-for="connection in connections"
						:key="connection.server_name"
						:connection="connection"
						:busy="busy === connection.server_name"
						@test="testConnection"
						@toggle="toggleEnabled"
						@remove="requestRemove"
						@edit="openEditForm"
						@open="openDetail"
						@reconnect="openReconnect"
					/>
				</div>
			</template>
		</section>

		<ExternalClientsPanel :endpoint-url="userStore.mcpEndpointUrl" />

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
			:open="Boolean(removeTarget)"
			title="Remove this connection?"
			:message="removeTarget ? `This removes ${removeTarget} and its stored credentials. You'll need to add it again to reconnect.` : ''"
			confirm-label="Remove"
			destructive
			@confirm="confirmRemove"
			@cancel="cancelRemove"
		/>
	</div>
</template>

<script setup>
import { useUserStore } from "@/stores/userStore";
import ConnectionCard from "./connections/ConnectionCard.vue";
import ConnectionForm from "./connections/ConnectionForm.vue";
import ExternalClientsPanel from "./connections/ExternalClientsPanel.vue";
import ConnectWizard from "./connections/ConnectWizard.vue";
import ConnectorCatalog from "./connections/catalog/ConnectorCatalog.vue";
import ConfirmModal from "@/components/common/ConfirmModal.vue";
import { useConnectionsPage } from "./connections/useConnectionsPage";

const userStore = useUserStore();
const {
	connections,
	arUnreachable,
	loadError,
	loading,
	retrying,
	summary,
	busy,
	connectedNames,
	existingNames,
	removeTarget,
	formOpen,
	editingConnection,
	formSaving,
	wizardOpen,
	wizardHandle,
	wizardReauth,
	sheetHandle,
	sheetConnector,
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
} = useConnectionsPage();
</script>

<style scoped>
.connections-settings {
	display: flex;
	flex-direction: column;
	gap: var(--ql-space-6);
	width: 100%;
	padding: var(--ql-space-6);
}

.connections-section {
	display: flex;
	flex-direction: column;
	gap: var(--ql-space-3);
}

.connections-section__title {
	margin: 0;
	font-size: 0.9375rem;
	font-weight: 600;
	color: var(--ql-text);
}

.connections-header {
	display: flex;
	align-items: flex-end;
	gap: var(--ql-space-4);
}

.connections-heading {
	min-width: 0;
}

.connections-title {
	margin: 0;
	font-family: var(--ql-font-display, Georgia, "Source Serif 4", serif);
	font-size: 22px;
	line-height: 1.15;
	letter-spacing: -0.01em;
	color: var(--ql-text);
}

.connections-stat {
	margin: 3px 0 0;
	font-size: 12px;
	color: var(--ql-text-muted);
}

/* Secondary: the catalog is the first way in; a custom endpoint is the escape hatch. */
.connections-add {
	margin-left: auto;
	flex-shrink: 0;
	padding: 7px 14px;
	border: 1px solid var(--ql-border);
	border-radius: var(--ql-radius-sm);
	background: var(--ql-surface);
	font: inherit;
	font-size: 0.8125rem;
	color: var(--ql-text);
	cursor: pointer;
	transition: border-color 0.12s ease, color 0.12s ease;
}

.connections-add:hover {
	border-color: var(--ql-accent);
	color: var(--ql-accent);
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
	color: var(--ql-text-muted);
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

	.connections-header {
		flex-wrap: wrap;
		align-items: flex-start;
	}

	.connections-add {
		margin-left: 0;
	}
}
</style>
