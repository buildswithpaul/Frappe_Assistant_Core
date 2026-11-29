<template>
	<WizardShell :eyebrow="connector.title || connector.slug" :error="error" @close="requestClose">
		<template v-if="state === 'choose'">
			<!-- Text Editor HTML authored on AR: sanitized, never bound raw. -->
			<div
				v-if="descriptionHtml"
				class="connector-sheet__description"
				data-test="description"
				v-html="descriptionHtml"
			></div>
			<p v-if="connector.admin_note" class="connector-sheet__note" data-test="admin-note">
				{{ connector.admin_note }}
			</p>

			<AppChecklist v-model="selected" :apps="connector.apps || []" :disabled="busy" />

			<KeyStep
				v-if="isKey"
				:key-help="connector.key_help || ''"
				:busy="busy"
				:disabled="!selected.length"
				@submit="begin"
			/>
			<button
				v-else
				type="button"
				class="connector-sheet__continue"
				data-test="continue"
				:disabled="busy || !selected.length"
				@click="begin(null)"
			>
				{{ __("Continue with {0}", [connector.publisher || connector.title]) }}
			</button>
		</template>

		<p v-else-if="state === 'loading'" class="connector-sheet__muted">{{ __("Loading…") }}</p>

		<WizardOutcome
			v-else-if="state === 'away'"
			data-test="away"
			tone="waiting"
			:title="__('Taking you to sign in')"
			:detail="__('Finish signing in and you\'ll land back here.')"
		/>

		<SheetReview
			v-else-if="state === 'review'"
			:apps="sessionApps"
			:saving="busy"
			@add="commit"
		/>

		<WizardOutcome
			v-else-if="state === 'added'"
			data-test="added"
			tone="done"
			:title="__('{0} is connected', [connector.title || connector.slug])"
		/>

		<p v-else-if="state === 'unsupported'" class="connector-sheet__muted" data-test="unsupported">
			{{ __("Connecting from the catalog is not available on your assistant runtime yet.") }}
		</p>

		<template #footer>
			<button
				v-if="error"
				type="button"
				class="connector-sheet__retry"
				data-test="try-again"
				@click="tryAgain"
			>
				{{ __("Try again") }}
			</button>
		</template>
	</WizardShell>
</template>

<script setup>
import { computed, onMounted, ref } from "vue";
import { api } from "@/api/client";
import { __ } from "@/utils/i18n";
import { renderConnectorDescription } from "@/utils/markdown";
import WizardShell from "../wizard/WizardShell.vue";
import WizardOutcome from "../wizard/WizardOutcome.vue";
import AppChecklist from "./sheet/AppChecklist.vue";
import KeyStep from "./sheet/KeyStep.vue";
import SheetReview from "./sheet/SheetReview.vue";
import { defaultSelection, isKeyConnector } from "./connectorState";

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

const isKey = computed(() => isKeyConnector(props.connector));
const descriptionHtml = computed(() => renderConnectorDescription(props.connector.description));

function isSafeAuthorizeUrl(url) {
	try {
		return new URL(url).protocol === "https:";
	} catch {
		return false;
	}
}

async function begin(apiKey) {
	error.value = "";
	busy.value = true;
	try {
		const payload = await api.connections.beginConnectorConnect(
			props.connector.slug,
			selected.value,
			apiKey
		);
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
	error.value = "";
	try {
		// A connector session ignores the name: AR names each row after its app.
		const result = await api.connections.commitConnect(
			sessionHandle.value,
			props.connector.title || props.connector.slug
		);
		committed.value = true;
		state.value = "added";
		emit("added", result?.mcp_server_names || []);
	} catch (err) {
		error.value = err?.message || __("Couldn't add those apps.");
	} finally {
		busy.value = false;
	}
}

function abandon() {
	if (sessionHandle.value && !committed.value) {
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
	abandon();
	emit("close");
}

onMounted(() => {
	if (props.handle) resume();
});
</script>

<style scoped>
.connector-sheet__description {
	font-size: 0.8125rem;
	line-height: 1.6;
	color: var(--ql-text-secondary);
}

.connector-sheet__description :deep(p) {
	margin: 0 0 0.5em;
}

.connector-sheet__description :deep(a) {
	color: var(--ql-accent);
}

.connector-sheet__note {
	margin: 0;
	padding: 0.625rem 0.75rem;
	border: 1px solid var(--ql-border);
	border-radius: var(--ql-radius-md);
	background: var(--ql-subtle);
	font-size: 0.8125rem;
	line-height: 1.5;
	color: var(--ql-text);
}

.connector-sheet__continue {
	align-self: flex-start;
	padding: 7px 14px;
	border: 1px solid var(--ql-accent);
	border-radius: var(--ql-radius-sm);
	background: var(--ql-accent);
	font: inherit;
	font-size: 0.8125rem;
	color: var(--ql-surface);
	cursor: pointer;
}

.connector-sheet__continue:disabled {
	cursor: not-allowed;
	opacity: 0.55;
}

.connector-sheet__muted {
	margin: 0;
	font-size: 0.875rem;
	color: var(--ql-text-secondary);
}

.connector-sheet__retry {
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
