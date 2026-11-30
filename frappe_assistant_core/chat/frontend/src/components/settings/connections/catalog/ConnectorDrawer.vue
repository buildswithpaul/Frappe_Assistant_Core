<template>
	<DrawerShell :labelledby="headingId" @close="requestClose">
		<template #header>
			<div class="connector-drawer__identity" data-test="drawer-header">
				<ConnectorLogo :icon="connector.icon" :title="title" :size="44" />
				<div class="connector-drawer__names">
					<h2 :id="headingId" class="connector-drawer__title" data-test="drawer-title">{{ title }}</h2>
					<p class="connector-drawer__meta">
						<span v-if="connector.publisher" data-test="drawer-publisher">{{ connector.publisher }}</span>
						<span v-if="badge" class="connector-drawer__badge" data-test="release-badge">{{ badge }}</span>
					</p>
				</div>
			</div>
		</template>

		<template v-if="state === 'choose'">
			<!-- Text Editor HTML authored on AR: sanitized, never bound raw. -->
			<div
				v-if="descriptionHtml"
				class="connector-drawer__description"
				data-test="description"
				v-html="descriptionHtml"
			></div>
			<p v-if="connector.admin_note" class="connector-drawer__note" data-test="admin-note">
				{{ connector.admin_note }}
			</p>

			<AppPicker v-if="hasApps" v-model="selected" :apps="connector.apps" :disabled="busy" />
			<p v-if="!hasApps" class="connector-drawer__muted" data-test="no-apps">
				{{ __("This connector's apps couldn't be loaded.") }}
			</p>
			<p v-else-if="!canAdd" class="connector-drawer__muted" data-test="all-connected">
				{{ __("All {0} apps are connected.", [title]) }}
			</p>
			<AllowList v-else :lines="allowLines" />

			<KeyStep
				v-if="canAdd && isKey"
				:key-help="connector.key_help || ''"
				:busy="busy"
				:disabled="!selected.length"
				@submit="begin"
			/>
			<button
				v-else-if="canAdd"
				type="button"
				class="connector-drawer__primary"
				data-test="continue"
				:disabled="busy || !selected.length"
				@click="begin(null)"
			>
				{{ __("Continue with {0}", [vendor]) }}
			</button>
		</template>

		<p v-else-if="state === 'loading'" class="connector-drawer__muted">{{ __("Loading…") }}</p>

		<WizardOutcome
			v-else-if="state === 'away'"
			data-test="away"
			tone="waiting"
			:title="__('Taking you to sign in')"
			:detail="__('Finish signing in and you\'ll land back here.')"
		/>

		<ReviewStep v-else-if="state === 'review'" :apps="sessionApps" :vendor="vendor" :saving="busy" @add="commit" />

		<WizardOutcome
			v-else-if="state === 'added'"
			data-test="added"
			tone="done"
			:title="__('{0} is connected', [title])"
		/>

		<p v-else-if="state === 'unsupported'" class="connector-drawer__muted" data-test="unsupported">
			{{ __("Connecting from the catalog is not available on your assistant runtime yet.") }}
		</p>

		<p v-if="error" class="connector-drawer__error" role="alert" data-test="error">{{ error }}</p>
		<button v-if="error" type="button" class="connector-drawer__retry" data-test="try-again" @click="tryAgain">
			{{ __("Try again") }}
		</button>
	</DrawerShell>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, useId } from "vue";
import { api } from "@/api/client";
import { __ } from "@/utils/i18n";
import { renderConnectorDescription } from "@/utils/markdown";
import WizardOutcome from "../wizard/WizardOutcome.vue";
import ConnectorLogo from "./ConnectorLogo.vue";
import AllowList from "./drawer/AllowList.vue";
import AppPicker from "./drawer/AppPicker.vue";
import DrawerShell from "./drawer/DrawerShell.vue";
import KeyStep from "./drawer/KeyStep.vue";
import ReviewStep from "./drawer/ReviewStep.vue";
import {
	defaultSelection,
	hasAppsToAdd,
	isKeyConnector,
	permissionsToAllow,
	releaseBadge,
} from "./connectorState";

const props = defineProps({
	// A list_connectors entry; on a resumed sign-in it may hold only the slug.
	connector: { type: Object, required: true },
	// A session handle to resume at review (the ?connect= deep link).
	handle: { type: String, default: "" },
});

const emit = defineEmits(["added", "close"]);

const state = ref(props.handle ? "loading" : "choose");
const selected = ref(defaultSelection(props.connector));
const sessionHandle = ref(props.handle);
const sessionApps = ref([]);
const error = ref("");
const busy = ref(false);
const committed = ref(false);
const committing = ref(false);
// Set once the user dismisses the drawer: a sign-in still starting must not
// carry them off to the vendor after they said no.
let closed = false;
const headingId = useId();

const title = computed(() => props.connector.title || props.connector.slug);
// Who the user signs in with, and who grants (or withholds) access.
const vendor = computed(() => props.connector.publisher || title.value);
const badge = computed(() => releaseBadge(props.connector));
const isKey = computed(() => isKeyConnector(props.connector));
// A resumed sign-in for a connector missing from the catalog has no apps to
// list: that is not the same as every app being connected.
const hasApps = computed(() => (props.connector.apps || []).length > 0);
// Apps left to add; none (all connected, or none known) means no sign-in to start.
const canAdd = computed(() => hasAppsToAdd(props.connector));
const descriptionHtml = computed(() => renderConnectorDescription(props.connector.description));
const allowLines = computed(() => permissionsToAllow(props.connector, selected.value));

function isSafeAuthorizeUrl(url) {
	try {
		return new URL(url).protocol === "https:";
	} catch {
		return false;
	}
}

async function begin(apiKey) {
	if (busy.value) return;
	error.value = "";
	busy.value = true;
	try {
		const payload = await api.connections.beginConnectorConnect(props.connector.slug, selected.value, apiKey);
		if (closed) {
			if (payload?.handle) api.connections.abandonConnect(payload.handle).catch(() => {});
			return;
		}
		if (payload?.supported === false) {
			state.value = "unsupported";
			return;
		}
		sessionHandle.value = payload?.handle || "";
		if (payload?.authorize_url) {
			leaveForAuth(payload.authorize_url);
			return;
		}
		// A key connector's session comes back already authorized: no redirect.
		await loadSession();
	} catch (err) {
		error.value = err?.message || __("Couldn't start the sign-in.");
	} finally {
		busy.value = false;
	}
}

function leaveForAuth(url) {
	if (!isSafeAuthorizeUrl(url)) {
		error.value = __("That sign-in link isn't a secure address.");
		return;
	}
	state.value = "away";
	window.location.assign(url);
}

async function loadSession() {
	const session = await api.connections.getConnectSession(sessionHandle.value);
	if (session?.status === "Committed") {
		// Finished in another tab: the rows exist, so the page still refreshes.
		// The session payload does not name them.
		committed.value = true;
		state.value = "added";
		emit("added", []);
		return;
	}
	if (session?.status !== "Authorized") {
		error.value =
			session?.status === "Failed"
				? session.error_message || __("That sign-in couldn't be completed.")
				: __("The sign-in didn't finish.");
		return;
	}
	sessionApps.value = session.apps || [];
	state.value = "review";
}

async function resume() {
	busy.value = true;
	try {
		await loadSession();
	} catch (err) {
		error.value = err?.message || __("That sign-in link has expired. Start again.");
	} finally {
		busy.value = false;
		if (state.value === "loading") state.value = "failed";
	}
}

async function commit() {
	busy.value = true;
	committing.value = true;
	error.value = "";
	try {
		// A connector session ignores the name: AR names each row after its app.
		const result = await api.connections.commitConnect(sessionHandle.value, title.value);
		committed.value = true;
		state.value = "added";
		emit("added", result?.mcp_server_names || []);
	} catch (err) {
		error.value = err?.message || __("Couldn't add those apps.");
	} finally {
		busy.value = false;
		committing.value = false;
	}
}

function abandon() {
	// A commit in flight may already have created the rows: leave it to finish.
	if (sessionHandle.value && !committed.value && !committing.value) {
		api.connections.abandonConnect(sessionHandle.value).catch(() => {});
	}
	sessionHandle.value = "";
}

function tryAgain() {
	abandon();
	error.value = "";
	sessionApps.value = [];
	selected.value = defaultSelection(props.connector);
	state.value = "choose";
}

function requestClose() {
	closed = true;
	abandon();
	emit("close");
}

onMounted(() => {
	if (props.handle) resume();
});

// A resumed sign-in can replace this drawer without a close. abandon() clears
// the handle, so a drawer already closed abandons nothing twice.
onBeforeUnmount(() => {
	closed = true;
	abandon();
});
</script>

<style scoped>
.connector-drawer__identity {
	display: flex;
	align-items: center;
	gap: var(--ql-space-3);
	min-width: 0;
}

.connector-drawer__names {
	display: flex;
	flex-direction: column;
	gap: 2px;
	min-width: 0;
}

.connector-drawer__title {
	margin: 0;
	overflow: hidden;
	font-size: 1rem;
	font-weight: 600;
	line-height: 1.3;
	text-overflow: ellipsis;
	white-space: nowrap;
	color: var(--ql-text);
}

.connector-drawer__meta {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: var(--ql-space-2);
	margin: 0;
	font-size: 0.75rem;
	color: var(--ql-text-muted);
}

.connector-drawer__badge {
	padding: 1px 6px;
	border: 1px solid var(--ql-border);
	border-radius: 999px;
	font-size: 0.6875rem;
	font-weight: 500;
	color: var(--ql-text-secondary);
}

.connector-drawer__description {
	font-size: 0.8125rem;
	line-height: 1.6;
	color: var(--ql-text-secondary);
}

.connector-drawer__description :deep(p) {
	margin: 0 0 0.5em;
}

.connector-drawer__description :deep(a) {
	color: var(--ql-accent);
}

.connector-drawer__note {
	margin: 0;
	padding: 0.625rem 0.75rem;
	border: 1px solid var(--ql-border);
	border-radius: var(--ql-radius-md);
	background: var(--ql-subtle);
	font-size: 0.8125rem;
	line-height: 1.5;
	color: var(--ql-text);
}

.connector-drawer__primary {
	align-self: stretch;
	padding: 9px 14px;
	border: 1px solid var(--ql-accent);
	border-radius: var(--ql-radius-sm);
	background: var(--ql-accent);
	font: inherit;
	font-size: 0.875rem;
	font-weight: 500;
	color: var(--ql-surface);
	cursor: pointer;
}

.connector-drawer__primary:hover:not(:disabled) {
	background: var(--ql-accent-hover);
}

.connector-drawer__primary:disabled {
	cursor: not-allowed;
	opacity: 0.55;
}

.connector-drawer__muted {
	margin: 0;
	font-size: 0.875rem;
	color: var(--ql-text-secondary);
}

.connector-drawer__error {
	margin: 0;
	padding: 0.625rem 0.75rem;
	border: 1px solid color-mix(in srgb, var(--ql-danger) 45%, transparent);
	border-radius: var(--ql-radius-md);
	background: color-mix(in srgb, var(--ql-danger) 8%, transparent);
	font-size: 0.8125rem;
	line-height: 1.5;
	color: var(--ql-text);
}

.connector-drawer__retry {
	align-self: flex-start;
	padding: 0;
	background: none;
	border: none;
	font: inherit;
	font-size: 0.8125rem;
	color: var(--ql-accent);
	text-decoration: underline;
	cursor: pointer;
}
</style>
