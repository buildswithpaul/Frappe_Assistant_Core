<template>
	<fieldset class="app-checklist" data-test="app-checklist">
		<legend class="app-checklist__legend">{{ __("Apps") }}</legend>
		<label
			v-for="app in apps"
			:key="app.app_key"
			class="app-checklist__row"
			:class="{ 'is-done': isConnected(app) }"
			:data-test="`app-${app.app_key}`"
		>
			<input
				type="checkbox"
				class="app-checklist__box"
				:checked="isConnected(app) || modelValue.includes(app.app_key)"
				:disabled="isConnected(app) || disabled"
				@change="toggle(app.app_key, $event.target.checked)"
			/>
			<span class="app-checklist__name">{{ app.app_name }}</span>
			<span v-if="stateLabel(app)" class="app-checklist__state" data-test="app-state">
				{{ stateLabel(app) }}
			</span>
		</label>
	</fieldset>
</template>

<script setup>
import { __ } from "@/utils/i18n";

// The apps of one connector, as list_connectors gives them. An app already
// connected, either through the catalog or by hand, is shown ticked and
// cannot be chosen again: AR refuses a duplicate either way.
const props = defineProps({
	apps: { type: Array, default: () => [] },
	modelValue: { type: Array, default: () => [] },
	disabled: { type: Boolean, default: false },
});

const emit = defineEmits(["update:modelValue"]);

const isConnected = (app) => app.state === "connected" || app.state === "connected_manually";

function stateLabel(app) {
	if (app.state === "connected") return __("Connected");
	if (app.state === "connected_manually") return __("Connected (added manually)");
	return "";
}

function toggle(appKey, checked) {
	const rest = props.modelValue.filter((key) => key !== appKey);
	emit("update:modelValue", checked ? [...rest, appKey] : rest);
}
</script>

<style scoped>
.app-checklist {
	display: flex;
	flex-direction: column;
	gap: 2px;
	margin: 0;
	padding: 0;
	border: none;
}

.app-checklist__legend {
	margin-bottom: var(--ql-space-2);
	padding: 0;
	font-size: 0.75rem;
	font-weight: 600;
	color: var(--ql-text-muted);
}

.app-checklist__row {
	display: flex;
	align-items: center;
	gap: var(--ql-space-2);
	padding: 6px 0;
	font-size: 0.875rem;
	color: var(--ql-text);
	cursor: pointer;
}

.app-checklist__row.is-done {
	cursor: default;
	color: var(--ql-text-secondary);
}

.app-checklist__box {
	accent-color: var(--ql-accent);
}

.app-checklist__name {
	flex: 1;
	min-width: 0;
}

.app-checklist__state {
	font-size: 0.75rem;
	color: var(--ql-text-muted);
}
</style>
