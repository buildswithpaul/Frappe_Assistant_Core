<template>
	<section v-if="!isUnsupported" class="skills-tab" data-test="skills-tab">
		<p v-if="loading" class="skills-tab__notice" data-test="loading">{{ __("Loading skills…") }}</p>

		<div v-else-if="reauthNeeded" class="skills-tab__reauth" data-test="reauth-prompt">
			<p class="skills-tab__notice">
				{{ __("Reconnect {0} to see its skills — its access has expired.", [connection.server_name]) }}
			</p>
			<button
				type="button"
				class="skills-tab__reconnect"
				data-test="reauth-reconnect"
				@click="$emit('reconnect', connection.server_name)"
			>
				{{ __("Reconnect") }}
			</button>
		</div>

		<p v-else-if="errorMessage" class="skills-tab__notice" data-test="error">
			{{ errorMessage }}
		</p>

		<p v-else-if="!skills.length" class="skills-tab__notice" data-test="empty">
			{{ __("{0} offers no skills.", [connection.server_name]) }}
		</p>

		<template v-else>
			<p class="skills-tab__notice" data-test="intro">
				{{ __("The assistant reads these before using {0}'s tools.", [connection.server_name]) }}
			</p>
			<div class="skills-tab__all" data-test="all-row">
				<span class="skills-tab__name">{{ __("All on") }}</span>
				<input
					ref="allSwitch"
					type="checkbox"
					role="switch"
					class="skills-tab__switch"
					:checked="allOn"
					:disabled="saving"
					:aria-label="__('Use every skill')"
					data-test="all-switch"
					@change="onAllSwitch"
				/>
			</div>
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
						:disabled="saving"
						:aria-label="__('Use {0}', [skill.name])"
						data-test="skill-switch"
						@change="onSkillSwitch(skill.uri, $event)"
					/>
				</li>
			</ul>
			<p class="skills-tab__save-note" role="status" data-test="save-note">{{ saveNote }}</p>
		</template>
	</section>
</template>

<script setup>
import { computed, nextTick, onMounted, onScopeDispose, ref, watch } from "vue";
import api from "@/api/client";
import { useToast } from "@/composables/useToast";
import { __ } from "@/utils/i18n";
import { needsReauth } from "./connectionStatus";

const SAVED_NOTE_MS = 3000;

const props = defineProps({
	connection: { type: Object, required: true },
});

const emit = defineEmits(["saved", "reconnect", "unsupported"]);

const { showError } = useToast();

const loading = ref(true);
const isUnsupported = ref(false);
const reauthNeeded = ref(false);
const errorMessage = ref("");
const skills = ref([]);
// Skills are blocked by URI: the name is display text and can repeat across servers.
// This is what AR stores; it only changes when a save succeeds or the list is re-read.
const blockedUris = ref(new Set());
const saving = ref(false);
const saveNote = ref("");
const allSwitch = ref(null);
let saveNoteTimer = null;

// "Saved" is a passing confirmation, not a status that stays.
function showSaved() {
	clearTimeout(saveNoteTimer);
	saveNote.value = __("Saved");
	saveNoteTimer = setTimeout(() => {
		saveNote.value = "";
	}, SAVED_NOTE_MS);
}

onScopeDispose(() => clearTimeout(saveNoteTimer));

const onCount = computed(() => skills.value.filter((s) => !blockedUris.value.has(s.uri)).length);
const allOn = computed(() => onCount.value === skills.value.length);
const someOn = computed(() => onCount.value > 0 && !allOn.value);

// The native switch has a mixed state: some skills on, some off.
watch(
	[someOn, allSwitch],
	() => {
		if (allSwitch.value) allSwitch.value.indeterminate = someOn.value;
	},
	{ flush: "post" }
);

async function load() {
	const name = props.connection.server_name;
	if (needsReauth(props.connection)) {
		reauthNeeded.value = true;
		return;
	}
	const result = await api.connections.listSkills(name);
	if (result?.supported === false) {
		isUnsupported.value = true;
		emit("unsupported");
		return;
	}
	skills.value = result?.skills || [];
	const listed = new Set(skills.value.map((s) => s.uri));
	// AR lists only the skills the server offers now, so a stored block on a skill it
	// stopped offering has no row. `blocked_uris` carries the whole stored list; an AR
	// that predates it falls back to URIs this tab already saw, so a later write never
	// silently unblocks them.
	const stale = [...blockedUris.value].filter((uri) => !listed.has(uri));
	blockedUris.value = new Set([
		...(result?.blocked_uris ?? stale),
		...skills.value.filter((s) => s.blocked).map((s) => s.uri),
	]);
}

async function refresh() {
	loading.value = true;
	reauthNeeded.value = false;
	errorMessage.value = "";
	try {
		await load();
	} catch (err) {
		errorMessage.value = err?.message || __("Couldn't load skills for {0}.", [props.connection.server_name]);
	} finally {
		loading.value = false;
	}
}

onMounted(refresh);

// A reconnect can land after this tab mounts on the stale Token Expired row.
watch(() => props.connection.status, refresh);

// Writes the full blocked list, not a diff: AR replaces the stored list. After a
// failure nothing local can be trusted, so the list is re-read from AR.
async function save(next) {
	saving.value = true;
	clearTimeout(saveNoteTimer);
	saveNote.value = "";
	try {
		const result = await api.connections.setSkillVisibility(props.connection.server_name, [...next]);
		if (!result?.success) throw new Error(__("Couldn't save skill visibility."));
		blockedUris.value = next;
		showSaved();
		emit("saved");
	} catch (err) {
		showError(err?.message || __("Couldn't save skill visibility."));
		await refresh();
	} finally {
		saving.value = false;
	}
}

// Like the Tools tab, a switch shows what is stored until the save lands.
function holdStored(event, checked) {
	event.target.checked = checked;
}

function onSkillSwitch(uri, event) {
	const on = event.target.checked;
	holdStored(event, !blockedUris.value.has(uri));
	const next = new Set(blockedUris.value);
	if (on) next.delete(uri);
	else next.add(uri);
	save(next);
}

// Only listed skills change; a blocked URI the list no longer carries stays blocked.
function onAllSwitch(event) {
	const on = event.target.checked;
	holdStored(event, allOn.value);
	const next = new Set(blockedUris.value);
	skills.value.forEach(({ uri }) => (on ? next.delete(uri) : next.add(uri)));
	save(next);
	nextTick(() => {
		if (allSwitch.value) allSwitch.value.indeterminate = someOn.value;
	});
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

.skills-tab__reconnect {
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

.skills-tab__switch:disabled {
	opacity: 0.6;
}

.skills-tab__all {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: var(--ql-space-3);
	padding: var(--ql-space-3) var(--ql-space-4);
	border: 1px solid var(--ql-border);
	border-radius: var(--ql-radius-md);
	background: var(--ql-subtle);
}

.skills-tab__save-note {
	min-height: 1.25em;
	margin: 0;
	font-size: 0.75rem;
	color: var(--ql-text-muted);
}
</style>
