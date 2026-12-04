<template>
	<section class="tools-tab" data-test="tools-tab">
		<p v-if="loading" class="tools-tab__notice" data-test="loading">{{ __("Loading tools…") }}</p>

		<div v-else-if="reauthNeeded" class="tools-tab__reauth" data-test="reauth-prompt">
			<p class="tools-tab__notice">
				{{
					__("{0}'s access has expired. Sign in again to see its tools.", [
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
				{{ __("Sign in again") }}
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
	</section>
</template>

<script setup>
import { __ } from "@/utils/i18n";
import FineTuneTools from "./FineTuneTools.vue";
import { asksWrites, switchWrites } from "./toolWrites";

// The tool list and its fine-tuning. The settings are the page's useToolSettings instance (the
// access level in the side column reads the same one); this tab only reads and writes tools.
const props = defineProps({
	connection: { type: Object, required: true },
	// What useToolSettings returns.
	settings: { type: Object, required: true },
});

defineEmits(["reconnect"]);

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
	apply,
} = props.settings;

const current = () => ({
	state: access.value.state,
	level: access.value.level,
	managed: managed.value,
	preferences: preferences.value,
	blocked: blocked.value,
});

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
