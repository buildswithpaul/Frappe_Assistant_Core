<template>
	<section v-if="!isUnsupported" class="skills-tab" data-test="skills-tab">
		<p v-if="loading" class="skills-tab__notice" data-test="loading">Loading skills…</p>

		<div v-else-if="reauthNeeded" class="skills-tab__reauth" data-test="reauth-prompt">
			<p class="skills-tab__notice">
				Reconnect {{ connection.server_name }} to see its skills — its access has expired.
			</p>
			<button
				type="button"
				class="skills-tab__reconnect"
				data-test="reauth-reconnect"
				@click="$emit('reconnect', connection.server_name)"
			>
				Reconnect
			</button>
		</div>

		<p v-else-if="errorMessage" class="skills-tab__notice" data-test="error">
			{{ errorMessage }}
		</p>

		<p v-else-if="!skills.length" class="skills-tab__notice" data-test="empty">
			{{ connection.server_name }} offers no skills.
		</p>

		<template v-else>
			<p class="skills-tab__notice" data-test="intro">
				The assistant reads these before using {{ connection.server_name }}'s tools.
			</p>
			<ul class="skills-tab__list">
				<li v-for="skill in skills" :key="skill.uri" class="skills-tab__row" data-test="skill-row">
					<div class="skills-tab__identity">
						<span class="skills-tab__name">{{ skill.name }}</span>
						<span v-if="skill.description" class="skills-tab__description">
							{{ skill.description }}
						</span>
					</div>
					<input
						type="checkbox"
						role="switch"
						class="skills-tab__switch"
						:checked="!blockedUris.has(skill.uri)"
						:aria-label="`Use ${skill.name}`"
						data-test="skill-switch"
						@change="toggle(skill.uri)"
					/>
				</li>
			</ul>
			<div class="skills-tab__actions">
				<button
					type="button"
					class="skills-tab__save"
					:disabled="!dirty || saving"
					data-test="save"
					@click="save"
				>
					{{ saving ? "Saving…" : "Save" }}
				</button>
			</div>
		</template>
	</section>
</template>

<script setup>
import { computed, onMounted, ref, watch } from "vue";
import api from "@/api/client";
import { useToast } from "@/composables/useToast";
import { needsReauth } from "./connectionStatus";

const props = defineProps({
	connection: { type: Object, required: true },
});

const emit = defineEmits(["saved", "reconnect", "unsupported"]);

const { showError, showSuccess } = useToast();

const loading = ref(true);
const isUnsupported = ref(false);
const reauthNeeded = ref(false);
const errorMessage = ref("");
const skills = ref([]);
// Skills are blocked by URI: the name is display text and can repeat across servers.
const blockedUris = ref(new Set());
const savedUris = ref(new Set());
const saving = ref(false);

const dirty = computed(
	() =>
		blockedUris.value.size !== savedUris.value.size ||
		[...blockedUris.value].some((uri) => !savedUris.value.has(uri))
);

async function load() {
	const name = props.connection.server_name;
	if (needsReauth(props.connection)) {
		reauthNeeded.value = true;
		return;
	}
	let result;
	try {
		result = await api.connections.listSkills(name);
	} catch (err) {
		// A failed read on an expired connection is the expiry, not a broken server.
		if (needsReauth(props.connection)) {
			reauthNeeded.value = true;
			return;
		}
		throw err;
	}
	if (result?.supported === false) {
		isUnsupported.value = true;
		emit("unsupported");
		return;
	}
	skills.value = result?.skills || [];
	const blocked = new Set(skills.value.filter((s) => s.blocked).map((s) => s.uri));
	blockedUris.value = blocked;
	savedUris.value = new Set(blocked);
}

async function refresh() {
	loading.value = true;
	reauthNeeded.value = false;
	errorMessage.value = "";
	try {
		await load();
	} catch (err) {
		errorMessage.value = err?.message || `Couldn't load skills for ${props.connection.server_name}.`;
	} finally {
		loading.value = false;
	}
}

onMounted(refresh);

// A reconnect can land after this tab mounts on the stale Token Expired row.
watch(() => props.connection.status, refresh);

function toggle(uri) {
	const next = new Set(blockedUris.value);
	if (!next.delete(uri)) next.add(uri);
	blockedUris.value = next;
}

async function save() {
	saving.value = true;
	try {
		// The full blocked list, not a diff: AR replaces the stored list.
		const result = await api.connections.setSkillVisibility(props.connection.server_name, [
			...blockedUris.value,
		]);
		if (!result?.success) throw new Error("Couldn't save skill visibility.");
		savedUris.value = new Set(blockedUris.value);
		showSuccess("Skills updated.");
		emit("saved");
	} catch (err) {
		showError(err?.message || "Couldn't save skill visibility.");
	} finally {
		saving.value = false;
	}
}
</script>

<style scoped>
.skills-tab {
	display: flex;
	flex-direction: column;
	gap: var(--ql-space-3);
}

.skills-tab__notice {
	margin: 0;
	font-size: 0.8125rem;
	color: var(--ql-text-muted);
}

.skills-tab__reauth {
	display: flex;
	align-items: center;
	gap: var(--ql-space-3);
	padding: var(--ql-space-3) var(--ql-space-4);
	border: 1px solid var(--ql-border);
	border-radius: var(--ql-radius-md);
	background: var(--ql-subtle);
}

.skills-tab__reconnect,
.skills-tab__save {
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

.skills-tab__save:disabled {
	opacity: 0.5;
	cursor: not-allowed;
}

.skills-tab__list {
	display: flex;
	flex-direction: column;
	margin: 0;
	padding: 0;
	list-style: none;
	border: 1px solid var(--ql-border);
	border-radius: var(--ql-radius-md);
}

.skills-tab__row {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: var(--ql-space-3);
	padding: var(--ql-space-3) var(--ql-space-4);
}

.skills-tab__row + .skills-tab__row {
	border-top: 1px solid var(--ql-border);
}

.skills-tab__identity {
	display: flex;
	flex-direction: column;
	gap: 2px;
	min-width: 0;
}

.skills-tab__name {
	font-size: 0.875rem;
	color: var(--ql-text);
}

.skills-tab__description {
	font-size: 0.75rem;
	color: var(--ql-text-muted);
}

.skills-tab__switch {
	flex-shrink: 0;
	accent-color: var(--ql-accent);
}

.skills-tab__actions {
	display: flex;
	justify-content: flex-end;
}
</style>
