<template>
	<fieldset class="app-picker" data-test="app-picker">
		<legend class="app-picker__legend">{{ __("Apps from {0}", [title]) }}</legend>
		<div class="app-picker__rows">
			<label
				v-for="app in apps"
				:key="app.app_key"
				class="app-picker__row"
				:class="{ 'is-done': isConnected(app), 'is-ticked': !isConnected(app) && isTicked(app) }"
				:data-test="`app-${app.app_key}`"
			>
				<Checkbox
					size="md"
					:model-value="isTicked(app)"
					:disabled="isConnected(app) || disabled"
					@update:model-value="(checked) => toggle(app.app_key, checked)"
				/>
				<ConnectorLogo :icon="app.icon || null" :fallback-icon="connectorIcon" :title="app.app_name" :size="28" />
				<span class="app-picker__text">
					<span class="app-picker__name">{{ app.app_name }}</span>
					<span v-if="app.description" class="app-picker__description" data-test="app-description">
						{{ app.description }}
					</span>
				</span>
				<Badge v-if="stateLabel(app)" theme="green" class="app-picker__state" data-test="app-state">
					{{ stateLabel(app) }}
				</Badge>
			</label>
		</div>
	</fieldset>
</template>

<script setup>
import { Badge, Checkbox } from "frappe-ui";
import { __ } from "@/utils/i18n";
import ConnectorLogo from "../ConnectorLogo.vue";
import { isAppConnected } from "../connectorState";

// The apps of one connector, as list_connectors gives them, each with its logo and one-line
// description when AR sends them. An app already connected, through the catalog or by hand, is
// shown ticked and cannot be chosen again: AR refuses a duplicate either way.
const props = defineProps({
	apps: { type: Array, default: () => [] },
	// The connector's title and logo: the group heading, and the logo an app without one falls back to.
	title: { type: String, default: "" },
	connectorIcon: { type: String, default: null },
	modelValue: { type: Array, default: () => [] },
	disabled: { type: Boolean, default: false },
});

const emit = defineEmits(["update:modelValue"]);

const isConnected = isAppConnected;
const isTicked = (app) => isConnected(app) || props.modelValue.includes(app.app_key);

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
	min-width: 0;
	margin: 0;
	padding: 0;
	border: none;
}

.app-picker__legend {
	margin-bottom: var(--ql-space-2);
	padding: 0;
	font-size: 12px;
	font-weight: 600;
	letter-spacing: 0.04em;
	text-transform: uppercase;
	color: var(--ql-text-secondary);
}

.app-picker__rows {
	overflow: hidden;
	border: 1px solid var(--ql-border);
	border-radius: 12px;
}

.app-picker__row {
	display: flex;
	align-items: center;
	gap: 12px;
	padding: 10px 12px;
	font-size: 14px;
	color: var(--ql-text);
	cursor: pointer;
	transition: background-color 0.15s ease;
}

.app-picker__row + .app-picker__row {
	border-top: 1px solid var(--ql-border);
}

.app-picker__row:hover {
	background: var(--ql-subtle);
}

.app-picker__row.is-ticked {
	background: var(--ql-accent-soft);
}

.app-picker__row.is-done {
	cursor: default;
	background: none;
}

.app-picker__text {
	display: flex;
	flex: 1;
	flex-direction: column;
	gap: 1px;
	min-width: 0;
}

.app-picker__name {
	font-weight: 500;
}

.app-picker__description {
	font-size: 12.5px;
	line-height: 1.45;
	color: var(--ql-text-secondary);
}

.app-picker__state {
	flex: none;
}

@media (prefers-reduced-motion: reduce) {
	.app-picker__row {
		transition: none;
	}
}
</style>
