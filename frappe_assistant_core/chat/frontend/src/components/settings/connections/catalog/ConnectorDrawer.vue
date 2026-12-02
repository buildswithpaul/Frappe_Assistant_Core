<template>
	<DrawerShell ref="shell" :labelledby="headingId" @close="requestClose">
		<template #header>
			<div class="connector-drawer__bar">
				<PanelStepper :steps="steps" :current="stepKey" />
			</div>
			<PanelHero
				:heading-id="headingId"
				:title="heroTitle"
				:icon="chosenApp?.icon || connector.icon || null"
				:fallback-icon="connector.icon || null"
				:via="chosenApp ? title : ''"
				:via-icon="connector.icon || null"
				:publisher="connector.publisher || ''"
				:badge="badge"
			/>
		</template>

		<ChooseStep
			v-if="state === 'choose'"
			v-model:selected="selected"
			v-model:api-key="apiKey"
			:connector="connector"
			:chosen-app="chosenApp"
			:mode="chooseMode"
			:title="title"
			:vendor="vendor"
			:busy="busy"
			@submit-key="begin"
		/>
		<WizardOutcome v-else-if="state === 'loading'" tone="waiting" :title="__('Loading…')" />
		<WizardOutcome
			v-else-if="state === 'away'"
			data-test="away"
			data-step-heading
			tabindex="-1"
			tone="waiting"
			:title="__('Taking you to {0}', [vendor])"
			:detail="__('Finish signing in there and you\'ll land back here.')"
		/>
		<ReviewStep
			v-else-if="state === 'review'"
			:apps="sessionApps"
			:vendor="vendor"
			:catalog-apps="connector.apps || []"
			:connector-icon="connector.icon || null"
		/>
		<DoneStep v-else-if="state === 'added'" :heading="doneHeading" :example="example" />
		<p
			v-else-if="state === 'unsupported'"
			class="connector-drawer__muted"
			data-test="unsupported"
			data-step-heading
			tabindex="-1"
		>
			{{ __("Connecting from the catalog is not available on your assistant runtime yet.") }}
		</p>

		<p v-if="error" class="connector-drawer__error" role="alert" data-test="error">{{ error }}</p>
		<button v-if="error" type="button" class="connector-drawer__retry" data-test="try-again" @click="tryAgain">
			{{ __("Try again") }}
		</button>

		<template #footer>
			<template v-if="state === 'choose' && (chooseMode === 'oauth' || chooseMode === 'key')">
				<Button variant="ghost" size="md" data-test="cancel" @click="requestClose">{{ __("Cancel") }}</Button>
				<Button
					v-if="chooseMode === 'key'"
					variant="solid"
					size="md"
					data-test="test-and-add"
					:disabled="!selected.length || !apiKey.trim()"
					:loading="busy"
					:loading-text="__('Testing…')"
					@click="begin(apiKey.trim())"
				>
					{{ __("Test and add") }}
				</Button>
				<Button
					v-else
					variant="solid"
					size="md"
					icon-right="lucide-external-link"
					data-test="continue"
					:disabled="!selected.length"
					:loading="busy"
					@click="begin(null)"
				>
					{{ __("Continue with {0}", [vendor]) }}
				</Button>
			</template>
			<Button v-else-if="state === 'away'" variant="ghost" size="md" data-test="back" @click="back">
				{{ __("Back") }}
			</Button>
			<template v-else-if="state === 'review'">
				<Button variant="ghost" size="md" data-test="not-now" @click="requestClose">{{ __("Not now") }}</Button>
				<Button
					variant="solid"
					size="md"
					data-test="add"
					:disabled="!anyGranted"
					:loading="busy"
					:loading-text="__('Adding…')"
					@click="commit"
				>
					{{ __("Add to FAC") }}
				</Button>
			</template>
			<template v-else-if="state === 'added'">
				<Button variant="outline" size="md" data-test="done" @click="requestClose">{{ __("Done") }}</Button>
				<Button variant="solid" size="md" data-test="start-chat" @click="emit('start-chat', example)">
					{{ __("Start a conversation") }}
				</Button>
			</template>
			<Button v-else variant="ghost" size="md" data-test="cancel" @click="requestClose">
				{{ state === "loading" ? __("Cancel") : __("Close") }}
			</Button>
		</template>
	</DrawerShell>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from "vue";
import { Button } from "frappe-ui";
import { api } from "@/api/client";
import { __ } from "@/utils/i18n";
import WizardOutcome from "../wizard/WizardOutcome.vue";
import ChooseStep from "./drawer/ChooseStep.vue";
import DoneStep from "./drawer/DoneStep.vue";
import DrawerShell from "./drawer/DrawerShell.vue";
import PanelHero from "./drawer/PanelHero.vue";
import PanelStepper from "./drawer/PanelStepper.vue";
import ReviewStep from "./drawer/ReviewStep.vue";
import { hasAppsToAdd, initialSelection, isKeyConnector, releaseBadge } from "./connectorState";
import { tryAsking } from "./tryAsking";

const props = defineProps({
	// A list_connectors entry; on a resumed sign-in it may hold only the slug.
	connector: { type: Object, required: true },
	// The app whose card opened the panel; null from a group header or a resumed sign-in.
	chosenAppKey: { type: String, default: null },
	// A session handle to resume at review (the ?connect= deep link).
	handle: { type: String, default: "" },
});

const emit = defineEmits(["added", "close", "start-chat"]);

// The stepper's step for each state: a resume reads its session on Sign in; Done marks all three.
const STEP_OF_STATE = {
	choose: "choose",
	unsupported: "choose",
	loading: "away",
	away: "away",
	failed: "away",
	review: "review",
	added: "done",
};

const state = ref(props.handle ? "loading" : "choose");
const selected = ref(initialSelection(props.connector, props.chosenAppKey));
// A key connector's key, held only until AR has taken it.
const apiKey = ref("");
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
const shell = ref(null);

const title = computed(() => props.connector.title || props.connector.slug);
// Who the user signs in with, and who grants (or withholds) access.
const vendor = computed(() => props.connector.publisher || title.value);
const badge = computed(() => releaseBadge(props.connector));
const chosenApp = computed(
	() => (props.connector.apps || []).find((app) => app.app_key === props.chosenAppKey) || null
);
const heroTitle = computed(() => chosenApp.value?.app_name || title.value);
// What Choose offers: the plan's lock, nothing to add (all connected, or no apps known), a key or a sign-in.
const chooseMode = computed(() => {
	if (props.connector.plan_allowed === false) return "locked";
	if (!hasAppsToAdd(props.connector)) return "none";
	return isKeyConnector(props.connector) ? "key" : "oauth";
});

const steps = computed(() => [
	{ key: "choose", label: __("Choose") },
	{ key: "away", label: __("Sign in with {0}", [vendor.value]) },
	{ key: "review", label: __("Review") },
]);
const stepKey = computed(() => STEP_OF_STATE[state.value] || "choose");

const grantedApps = computed(() => sessionApps.value.filter((app) => app.granted));
const anyGranted = computed(() => grantedApps.value.length > 0);
// A sign-in committed in another tab names no apps, so the panel's own title stands in.
const doneHeading = computed(() =>
	grantedApps.value.length > 1
		? __("{0} apps are connected", [grantedApps.value.length])
		: __("{0} is connected", [grantedApps.value[0]?.app_name || heroTitle.value])
);
// The chosen app's question when it was granted, else the first granted app's.
const example = computed(() => {
	const app =
		grantedApps.value.find((granted) => granted.app_key === props.chosenAppKey) ||
		grantedApps.value[0] ||
		chosenApp.value;
	return tryAsking(app?.app_key, app?.app_name || heroTitle.value);
});

function isSafeAuthorizeUrl(url) {
	try {
		return new URL(url).protocol === "https:";
	} catch {
		return false;
	}
}

async function begin(key) {
	if (busy.value) return;
	error.value = "";
	busy.value = true;
	try {
		const payload = await api.connections.beginConnectorConnect(props.connector.slug, selected.value, key);
		apiKey.value = "";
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

// Back is on screen only while the vendor's page is still loading: stopping that navigation keeps
// the user here, so the session it was for is dropped and Choose returns with the same ticks.
function back() {
	window.stop?.();
	abandon();
	state.value = "choose";
}

function tryAgain() {
	abandon();
	error.value = "";
	sessionApps.value = [];
	selected.value = initialSelection(props.connector, props.chosenAppKey);
	state.value = "choose";
	// Try again removes itself even when the step stays Choose.
	focusStep();
}

// A step change unmounts the footer button that was pressed, which would drop focus to <body> and
// leave a screen reader silent. Focus goes to the new step's [data-step-heading], else the panel's
// title (Choose). Not on first open, where DrawerShell focuses the panel.
async function focusStep() {
	await nextTick();
	if (closed) return;
	const heading = shell.value?.$el.querySelector("[data-step-heading]");
	(heading || document.getElementById(headingId))?.focus();
}

// A failed resume keeps its footer's Close focused, and its alert speaks for itself.
watch(state, (next) => {
	if (next !== "failed") focusStep();
});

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
/* A step's heading takes focus on a step change: the accent ring for a keyboard user, nothing new
   for a mouse user. */
:deep([data-step-heading]:focus) {
	outline: none;
}

:deep([data-step-heading]:focus-visible) {
	outline: 2px solid var(--ql-accent);
	outline-offset: 2px;
}

/* The stepper's row, as tall as the close button beside it. */
.connector-drawer__bar {
	display: flex;
	align-items: center;
	min-height: 1.75rem;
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
