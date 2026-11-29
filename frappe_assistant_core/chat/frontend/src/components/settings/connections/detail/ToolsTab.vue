<template>
	<section class="tools-tab" data-test="tools-tab">
		<p v-if="loading" class="tools-tab__notice" data-test="loading">Loading tools…</p>

		<div v-else-if="reauthNeeded" class="tools-tab__reauth" data-test="reauth-prompt">
			<p class="tools-tab__notice">
				Reconnect {{ connection.server_name }} to see its tools — its access has expired.
			</p>
			<button
				type="button"
				class="tools-tab__reconnect"
				data-test="reauth-reconnect"
				@click="$emit('reconnect', connection.server_name)"
			>
				Reconnect
			</button>
		</div>

		<p v-else-if="errorMessage" class="tools-tab__notice" data-test="error">
			{{ errorMessage }}
		</p>

		<template v-else>
			<p v-if="supportsBackground" class="tools-tab__hint" data-test="background-hint">
				Supports background tasks
			</p>
			<ToolPermissionsPanel
				:server-name="connection.server_name"
				:tools="tools"
				:tool-details="toolDetails"
				:blocked="blocked"
				:preferences="preferences"
				:slug="connection.slug || ''"
				:managed="Boolean(connection.managed)"
				:saving="saving"
				@save="save"
			/>
		</template>
	</section>
</template>

<script setup>
import { computed, onMounted, ref, watch } from "vue";
import api from "@/api/client";
import { useToast } from "@/composables/useToast";
import { useConnectionsStore } from "@/stores/connectionsStore";
import ToolPermissionsPanel from "../ToolPermissionsPanel.vue";
import { isBackgroundTool } from "./backgroundTools";
import { needsReauth } from "./connectionStatus";

const props = defineProps({
	connection: { type: Object, required: true },
});

const emit = defineEmits(["saved", "reconnect"]);

const { showError, showSuccess } = useToast();
const store = useConnectionsStore();

const loading = ref(true);
const reauthNeeded = ref(false);
const errorMessage = ref("");
const tools = ref([]);
const toolDetails = ref([]);
const blocked = ref([...(props.connection.blocked_tools || [])]);
const preferences = ref({});
const saving = ref(false);

const supportsBackground = computed(() => toolDetails.value.some(isBackgroundTool));

async function loadTools() {
	const name = props.connection.server_name;
	// AR already flagged this connection: a probe cannot succeed, and sending it
	// only costs a round trip before the same prompt.
	if (needsReauth(props.connection)) {
		reauthNeeded.value = true;
		return;
	}
	const result = await api.connections.test(name);
	if (result?.needs_reauth) {
		// The probe made AR mark the row expired; refresh so the header offers
		// Reconnect too. An expired connection still has tools — we just cannot
		// see them, and "couldn't load" would make the user doubt the server.
		reauthNeeded.value = true;
		try {
			await store.load({ force: true });
		} catch {
			// The prompt is already right; a failed refresh only leaves the header stale.
		}
		return;
	}
	if (!result?.success) {
		errorMessage.value = result?.error || `Couldn't load tools for ${name}.`;
		return;
	}
	tools.value = result.tools || [];
	toolDetails.value = result.tool_details || [];
	// Approval preferences live in AR against the model-visible tool name. Not
	// being able to read them is no reason to refuse the panel; it falls back
	// to the defaults.
	try {
		const prefs = await api.tools.listPreferences();
		preferences.value = prefs?.preferences || {};
	} catch {
		preferences.value = {};
	}
}

async function refresh() {
	loading.value = true;
	reauthNeeded.value = false;
	errorMessage.value = "";
	try {
		await loadTools();
	} catch (err) {
		errorMessage.value = err?.message || `Couldn't load tools for ${props.connection.server_name}.`;
	} finally {
		loading.value = false;
	}
}

onMounted(refresh);

// A reconnect closes the wizard before the store reload lands, so this tab can
// mount on the stale Token Expired row; re-read when the status catches up.
watch(() => props.connection.status, refresh);

async function save({ server_name, blocked_tools, preferences: changes }) {
	saving.value = true;
	try {
		// Visibility first: it is the one that changes what the assistant is
		// shown at all, so if the preference writes fail the user is left with
		// the safer half applied rather than a tool exposed on a stale rule.
		await api.connections.setToolVisibility(server_name, blocked_tools);
		for (const { tool_name, preference } of changes) {
			await api.tools.setPreference(tool_name, preference);
		}
		// The panel diffs against these, so a second save only sends what moved
		// since this one.
		blocked.value = blocked_tools;
		preferences.value = {
			...preferences.value,
			...Object.fromEntries(changes.map((c) => [c.tool_name, c.preference])),
		};
		showSuccess("Tool permissions updated.");
		emit("saved");
	} catch (err) {
		showError(err?.message || "Couldn't save tool permissions.");
	} finally {
		saving.value = false;
	}
}
</script>

<style scoped>
.tools-tab {
	display: flex;
	flex-direction: column;
	gap: var(--ql-space-3);
}

.tools-tab__notice {
	margin: 0;
	font-size: 0.8125rem;
	color: var(--ql-text-muted);
}

.tools-tab__reauth {
	display: flex;
	align-items: center;
	gap: var(--ql-space-3);
	padding: var(--ql-space-3) var(--ql-space-4);
	border: 1px solid var(--ql-border);
	border-radius: var(--ql-radius-md);
	background: var(--ql-subtle);
}

.tools-tab__reconnect {
	flex-shrink: 0;
	padding: 6px 12px;
	border: 1px solid var(--ql-accent);
	border-radius: var(--ql-radius-sm);
	background: var(--ql-accent);
	font: inherit;
	font-size: 0.8125rem;
	color: var(--ql-surface);
	cursor: pointer;
}

.tools-tab__hint {
	margin: 0;
	font-size: 0.75rem;
	color: var(--ql-text-muted);
}
</style>
