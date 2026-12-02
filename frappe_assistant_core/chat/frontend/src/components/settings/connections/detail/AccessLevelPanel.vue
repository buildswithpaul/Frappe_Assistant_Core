<template>
	<section v-if="visible" class="access-panel" data-test="access-panel">
		<h3 class="access-panel__title">{{ __("Access level") }}</h3>
		<!-- Holds the card's height while the tools load, so the column does not jump. -->
		<p v-if="loading" class="access-panel__loading" role="status" data-test="access-loading">
			{{ __("Loading…") }}
		</p>
		<AccessLevelCard
			v-else
			:level="access.level"
			:exception-count="access.exceptions.length"
			:busy="saving"
			@choose="chooseLevel"
		/>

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
import { computed, ref } from "vue";
import ConfirmModal from "@/components/common/ConfirmModal.vue";
import { __ } from "@/utils/i18n";
import AccessLevelCard from "./AccessLevelCard.vue";
import { levelWrites } from "./accessLevel";

// The connection's access level: the heading, the three-way choice and the confirmation a choice
// can ask for. It reads the page's useToolSettings instance (the Tools tab shares it), so it is
// the same on every tab. A managed connection, a failed load and a connection with no derivable
// level have no card, and then no heading either.
const props = defineProps({
	// What useToolSettings returns.
	settings: { type: Object, required: true },
});

const { loading, reauthNeeded, errorMessage, tools, preferences, blocked, access, managed, saving, apply } =
	props.settings;

const visible = computed(() => {
	if (managed.value) return false;
	if (loading.value) return true;
	return !reauthNeeded.value && !errorMessage.value && Boolean(access.value.level);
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
</script>

<style scoped>
.access-panel {
	display: flex;
	flex-direction: column;
	gap: var(--ql-space-2);
}

.access-panel__title {
	margin: 0;
	font-size: 0.8125rem;
	font-weight: 600;
	color: var(--ql-text);
}

/* As tall as the card it stands in for (three options). */
.access-panel__loading {
	display: flex;
	align-items: center;
	justify-content: center;
	min-height: 14rem;
	margin: 0;
	border: 1px solid var(--ql-border);
	border-radius: var(--ql-radius-md);
	font-size: 0.8125rem;
	color: var(--ql-text-secondary);
}
</style>
