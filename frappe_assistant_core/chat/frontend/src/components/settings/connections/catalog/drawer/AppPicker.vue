<template>
	<fieldset class="app-picker" data-test="app-picker">
		<legend class="app-picker__legend">{{ __("Apps") }}</legend>
		<label
			v-for="app in apps"
			:key="app.app_key"
			class="app-picker__row"
			:class="{ 'is-done': isConnected(app) }"
			:data-test="`app-${app.app_key}`"
		>
			<input
				type="checkbox"
				class="app-picker__box"
				:checked="isConnected(app) || modelValue.includes(app.app_key)"
				:disabled="isConnected(app) || disabled"
				@change="toggle(app.app_key, $event.target.checked)"
			/>
			<span class="app-picker__text">
				<span class="app-picker__name">{{ app.app_name }}</span>
				<span v-if="app.description" class="app-picker__description" data-test="app-description">
					{{ app.description }}
				</span>
			</span>
			<span v-if="stateLabel(app)" class="app-picker__state" data-test="app-state">
				{{ stateLabel(app) }}
			</span>
		</label>
	</fieldset>
</template>

<script setup>
import { __ } from "@/utils/i18n";
import { isAppConnected } from "../connectorState";

// The apps of one connector, as list_connectors gives them, each with its
// one-line description when AR sends one. An app already
// connected, either through the catalog or by hand, is shown ticked and
// cannot be chosen again: AR refuses a duplicate either way.
const props = defineProps({
	apps: { type: Array, default: () => [] },
	modelValue: { type: Array, default: () => [] },
	disabled: { type: Boolean, default: false },
});

const emit = defineEmits(["update:modelValue"]);

const isConnected = isAppConnected;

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
.app-picker {
	display: flex;
	flex-direction: column;
	gap: 2px;
	margin: 0;
	padding: 0;
	border: none;
}

.app-picker__legend {
	margin-bottom: var(--ql-space-2);
	padding: 0;
	font-size: 0.75rem;
	font-weight: 600;
	color: var(--ql-text-muted);
}

.app-picker__row {
	display: flex;
	align-items: flex-start;
	gap: var(--ql-space-2);
	padding: 6px 0;
	font-size: 0.875rem;
	color: var(--ql-text);
	cursor: pointer;
}

.app-picker__row.is-done {
	cursor: default;
	color: var(--ql-text-secondary);
}

.app-picker__box {
	flex: none;
	margin: 3px 0 0;
	accent-color: var(--ql-accent);
}

.app-picker__text {
	display: flex;
	flex: 1;
	flex-direction: column;
	gap: 1px;
	min-width: 0;
}

.app-picker__description {
	font-size: 0.75rem;
	line-height: 1.45;
	color: var(--ql-text-muted);
}

.app-picker__state {
	flex: none;
	padding-top: 2px;
	font-size: 0.75rem;
	color: var(--ql-text-muted);
}
</style>
