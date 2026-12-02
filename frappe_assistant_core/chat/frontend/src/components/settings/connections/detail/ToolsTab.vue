<template>
	<section class="tools-tab" data-test="tools-tab">
		<p v-if="loading" class="tools-tab__notice" data-test="loading">{{ __("Loading tools…") }}</p>

		<div v-else-if="reauthNeeded" class="tools-tab__reauth" data-test="reauth-prompt">
			<p class="tools-tab__notice">
				{{
					__("Reconnect {0} to see its tools — its access has expired.", [
						connection.server_name,
					])
				}}
			</p>
			<button
				type="button"
				class="tools-tab__reconnect"
				data-test="reauth-reconnect"
				@click="$emit('reconnect', connection.server_name)"
			>
				{{ __("Reconnect") }}
			</button>
		</div>

		<p v-else-if="errorMessage" class="tools-tab__notice" data-test="error">
			{{ errorMessage }}
		</p>

		<template v-else>
			<p v-if="supportsBackground" class="tools-tab__hint" data-test="background-hint">
				{{ __("Supports background tasks") }}
			</p>
			<p v-if="managed" class="tools-tab__notice" data-test="managed-line">
				{{ __("FACO asks before changes it judges risky.") }}
			</p>
			<!-- On the detail page the card sits in the side column; the state it shows is this tab's. -->
			<Teleport v-else-if="access.level" :to="accessSlot" :disabled="!accessSlot">
				<AccessLevelCard
					:level="access.level"
					:exception-count="access.exceptions.length"
					:busy="saving"
					@choose="chooseLevel"
				/>
			</Teleport>
			<FineTuneTools
				:tools="tools"
				:state="access.state"
				:exceptions="access.exceptions"
				:managed="managed"
				:start-open="managed || !access.level"
				:busy="saving"
				@toggle="(name, on) => toggleTools([name], on)"
				@set-asks="setAsks"
				@toggle-group="toggleGroup"
			/>
			<p class="tools-tab__save-note" role="status" data-test="save-note">{{ saveNote }}</p>
		</template>

		<ConfirmModal
			:open="Boolean(pendingLevel)"
			:title="confirmTitle"
			:message="__('Every tool that makes changes will follow the level you chose.')"
			:confirm-label="__('Replace')"
			:cancel-label="__('Cancel')"
			@confirm="confirmLevel"
			@cancel="pendingLevel = null"
		/>
	</section>
</template>

<script setup>
import { computed, inject, onMounted, ref, watch } from "vue";
import ConfirmModal from "@/components/common/ConfirmModal.vue";
import { __ } from "@/utils/i18n";
import AccessLevelCard from "./AccessLevelCard.vue";
import { ACCESS_SLOT } from "./accessSlot";
import FineTuneTools from "./FineTuneTools.vue";
import { levelWrites } from "./accessLevel";
import { asksWrites, switchWrites } from "./toolWrites";
import { useToolSettings } from "./useToolSettings";

const props = defineProps({
	connection: { type: Object, required: true },
});

const emit = defineEmits(["saved", "reconnect"]);

const accessSlot = inject(ACCESS_SLOT, null);

const {
	loading,
	reauthNeeded,
	errorMessage,
	tools,
	preferences,
	blocked,
	access,
	managed,
	saving,
	saveNote,
	supportsBackground,
	refresh,
	apply,
} = useToolSettings(() => props.connection, { onSaved: () => emit("saved") });

onMounted(refresh);

// A reconnect closes the wizard before the store reload lands, so this tab can
// mount on the stale Token Expired row; re-read when the status catches up.
watch(() => props.connection.status, refresh);

const current = () => ({
	state: access.value.state,
	level: access.value.level,
	managed: managed.value,
	preferences: preferences.value,
	blocked: blocked.value,
});

// The level a change tool holds now, in deriveAccess's terms.
const heldLevel = ({ on, asks }) => (!on ? "read_only" : asks ? "ask" : "full");

// Choosing a level resets every change tool, so it replaces only the change-tool
// exceptions that do not already hold it; read-tool exceptions are left alone.
const replacedCount = (level) =>
	access.value.exceptions.filter((name) => {
		const entry = access.value.state[name];
		return entry.kind === "change" && heldLevel(entry) !== level;
	}).length;

const pendingLevel = ref(null);

const confirmTitle = computed(() => {
	const count = replacedCount(pendingLevel.value);
	return count === 1
		? __("This replaces 1 custom setting")
		: __("This replaces {0} custom settings", [count]);
});

function writeLevel(level) {
	const writes = levelWrites(level, tools.value, {
		blocked: blocked.value,
		preferences: preferences.value,
	});
	// A value already stored is a round trip that changes nothing.
	writes.preferences = Object.fromEntries(
		Object.entries(writes.preferences).filter(([name, value]) => preferences.value[name] !== value)
	);
	return apply(writes);
}

function chooseLevel(level) {
	const replaced = replacedCount(level);
	if (level === access.value.level && !replaced) return;
	if (replaced) {
		pendingLevel.value = level;
		return;
	}
	writeLevel(level);
}

function confirmLevel() {
	const level = pendingLevel.value;
	pendingLevel.value = null;
	writeLevel(level);
}

function toggleTools(names, on) {
	apply(switchWrites(names, on, current()));
}

function toggleGroup(kind, on) {
	const names = tools.value
		.filter((tool) => access.value.state[tool.name].kind === kind)
		.map((tool) => tool.name);
	toggleTools(names, on);
}

function setAsks(name, asks) {
	apply(asksWrites(name, asks, current()));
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

.tools-tab__save-note {
	min-height: 1.25em;
	margin: 0;
	font-size: 0.75rem;
	color: var(--ql-text-muted);
}

.tools-tab__hint {
	margin: 0;
	font-size: 0.75rem;
	color: var(--ql-text-muted);
}
</style>
