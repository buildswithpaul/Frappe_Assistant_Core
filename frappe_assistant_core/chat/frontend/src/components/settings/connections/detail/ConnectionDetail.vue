<template>
	<div :class="['connection-detail', FUI_SCOPE]" data-test="connection-detail">
		<p v-if="store.loadError && !connection" class="connection-detail__notice">
			{{ __("Couldn't load this connection.") }}
			<button type="button" class="connection-detail__link" @click="reload">{{ __("Try again") }}</button>
		</p>
		<p v-else-if="!store.loaded" class="connection-detail__notice">{{ __("Loading…") }}</p>

		<div v-else-if="!connection" class="connection-detail__missing" data-test="missing">
			<p class="connection-detail__notice">{{ __("This connection no longer exists.") }}</p>
			<router-link class="connection-detail__link" data-test="back" :to="{ name: 'connections' }">
				{{ __("Back to connections") }}
			</router-link>
		</div>

		<template v-else>
			<router-link class="connection-detail__link" data-test="back" :to="{ name: 'connections' }">
				&larr; {{ __("Connections") }}
			</router-link>

			<DetailHeader
				:connection="connection"
				:connectors="store.connectors"
				:busy="isBusy(server)"
				@reconnect="openReconnect"
			/>

			<div class="connection-detail__columns">
				<div class="connection-detail__main" data-test="main-column">
					<nav class="connection-detail__tabs" role="tablist" data-test="tabs">
						<button
							v-for="tab in visibleTabs"
							:key="tab.key"
							type="button"
							role="tab"
							class="connection-detail__tab"
							:class="{ 'is-active': tab.key === activeKey }"
							:aria-selected="tab.key === activeKey"
							:data-test="`tab-${tab.key}`"
							@click="selectTab(tab.key)"
						>
							{{ tab.label }}
							<span v-if="tab.count !== null" class="connection-detail__count">
								{{ tab.count }}
							</span>
						</button>
					</nav>

					<component
						v-if="activeTab"
						:is="activeTab.component"
						:key="`${activeKey}:${reconnects}`"
						:connection="connection"
						:settings="settings"
						@reconnect="openReconnect"
						@unsupported="hideTab(activeKey)"
					/>
				</div>

				<DetailSide
					:connection="connection"
					:connectors="store.connectors"
					:busy="isBusy(server)"
					@reconnect="openReconnect"
					@toggle="toggleEnabled"
					@remove="requestRemove"
				>
					<template #access><AccessLevelPanel :settings="settings" /></template>
				</DetailSide>
			</div>
		</template>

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
			:open="Boolean(removeTarget)"
			:title="__('Remove this connection?')"
			:message="removeMessage"
			:confirm-label="__('Remove')"
			destructive
			@confirm="removeAndLeave"
			@cancel="cancelRemove"
		/>
	</div>
</template>

<script setup>
import { computed, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { FUI_SCOPE } from "@/constants/frappeUiScope";
import { __ } from "@/utils/i18n";
import ConnectWizard from "../ConnectWizard.vue";
import ConfirmDialog from "../ConfirmDialog.vue";
import { useConnectionsPage } from "../useConnectionsPage";
import { capabilityCounts } from "./capabilityCounts";
import AccessLevelPanel from "./AccessLevelPanel.vue";
import DetailHeader from "./DetailHeader.vue";
import DetailSide from "./DetailSide.vue";
import { useToolSettings } from "./useToolSettings";
import { DEFAULT_TAB, DETAIL_TABS } from "./detailTabs";

const props = defineProps({
	server: { type: String, required: true },
});

const route = useRoute();
const router = useRouter();

// Reconnect, remove and the wizard are the connections page's own handlers, so
// the list and the detail view cannot drift apart on what they do.
const {
	store,
	isBusy,
	connectedNames,
	removeTarget,
	wizardOpen,
	wizardHandle,
	wizardReauth,
	reload,
	requestRemove,
	cancelRemove,
	confirmRemove,
	openReconnect,
	toggleEnabled,
	closeWizard,
	onWizardAdded,
} = useConnectionsPage();

const connection = computed(() => store.byName(props.server));

// The header's logo comes from the catalog, which a deep link or reload has not loaded. It is an
// extra: a failure (or a connector that has left it) leaves the letter and nothing else changes.
onMounted(() => {
	if (store.catalogSupported !== true) store.loadConnectors();
});

// The tools and their settings are read once here: the Tools tab and the access level in the side
// column share them, so the card is the same on every tab. Until the connection has loaded there
// is only its name to give.
const settings = useToolSettings(() => connection.value ?? { server_name: props.server }, {
	onSaved: () => reload(),
});

const removeMessage = computed(() =>
	removeTarget.value
		? __("This removes {0} and its stored credentials. You'll need to add it again to reconnect.", [
				removeTarget.value,
			])
		: ""
);

// Tabs whose proxy reported `supported: false` for this connection.
const unsupported = ref(new Set());
// Bumped when the wizard closes, so the open tab re-reads what a reconnect fixed.
const reconnects = ref(0);

watch(wizardOpen, (open, wasOpen) => {
	if (wasOpen && !open) reconnects.value += 1;
});

// Read the tools when the connection arrives, when another one is opened, and when a reconnect
// closes (the wizard can close before the store reload lands, so the status change re-reads too).
watch(
	[() => props.server, () => Boolean(connection.value), () => connection.value?.status, reconnects],
	() => {
		if (connection.value) settings.refresh();
	},
	{ immediate: true }
);

const visibleTabs = computed(() => {
	const counts = Object.fromEntries(
		capabilityCounts(connection.value).map((c) => [c.key, c.count])
	);
	// An absent field (undefined) means an AR older than the tab; null means not measured yet.
	const offered = (tab) => !tab.countField || connection.value?.[tab.countField] !== undefined;
	return DETAIL_TABS.filter((tab) => offered(tab) && !unsupported.value.has(tab.key)).map((tab) => ({
		...tab,
		label: tab.label(),
		count: counts[tab.key] ?? null,
	}));
});

// An unknown or hidden ?tab= lands on Tools rather than a blank pane.
const activeKey = computed(() => {
	const wanted = String(route.query.tab || DEFAULT_TAB);
	const known = visibleTabs.value.some((tab) => tab.key === wanted);
	return known ? wanted : DEFAULT_TAB;
});

const activeTab = computed(() => visibleTabs.value.find((tab) => tab.key === activeKey.value));

// Once the connection is gone there is nothing left to show here.
async function removeAndLeave() {
	if (await confirmRemove()) router.replace({ name: "connections" });
}

function selectTab(key) {
	router.replace({ query: { ...route.query, tab: key } });
}

function hideTab(key) {
	unsupported.value = new Set([...unsupported.value, key]);
}
</script>

<style scoped>
.connection-detail {
	display: flex;
	flex-direction: column;
	gap: var(--ql-space-4);
	width: 100%;
	padding: var(--ql-space-6);
}

.connection-detail__notice {
	margin: 0;
	font-size: 0.8125rem;
	color: var(--ql-text-secondary);
}

.connection-detail__missing {
	display: flex;
	flex-direction: column;
	gap: var(--ql-space-2);
}

.connection-detail__link {
	align-self: flex-start;
	padding: 0;
	border: none;
	background: none;
	font: inherit;
	font-size: 0.8125rem;
	color: var(--ql-accent);
	text-decoration: none;
	cursor: pointer;
}

.connection-detail__link:focus-visible,
.connection-detail__tab:focus-visible {
	outline: 2px solid var(--ql-accent);
	outline-offset: 2px;
}

.connection-detail__link:hover {
	text-decoration: underline;
}

.connection-detail__columns {
	display: grid;
	grid-template-columns: minmax(0, 1fr);
	gap: var(--ql-space-6);
	align-items: start;
}

.connection-detail__main {
	display: flex;
	flex-direction: column;
	gap: var(--ql-space-4);
	min-width: 0;
}

/* Below 1100px the side column follows the tabs; from there it sits beside them. */
@media (min-width: 1100px) {
	.connection-detail__columns {
		grid-template-columns: minmax(0, 1fr) 320px;
	}
}

@media (max-width: 640px) {
	.connection-detail {
		padding: var(--ql-space-4);
	}
}

.connection-detail__tabs {
	display: flex;
	gap: var(--ql-space-4);
	border-bottom: 1px solid var(--ql-border);
}

.connection-detail__tab {
	margin-bottom: -1px;
	padding: var(--ql-space-2) 0;
	border: none;
	border-bottom: 2px solid transparent;
	background: none;
	font: inherit;
	font-size: 0.8125rem;
	color: var(--ql-text-secondary);
	cursor: pointer;
}

.connection-detail__tab:hover {
	color: var(--ql-text);
}

.connection-detail__tab.is-active {
	border-bottom-color: var(--ql-accent);
	color: var(--ql-text);
}

.connection-detail__count {
	margin-left: 4px;
	font-size: 0.75rem;
	color: var(--ql-text-secondary);
}
</style>
