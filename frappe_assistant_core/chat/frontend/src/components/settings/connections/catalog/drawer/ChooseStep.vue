<template>
	<div class="choose-step" data-test="choose-step">
		<p v-if="chosenApp?.description" class="choose-step__lead" data-test="description">
			{{ chosenApp.description }}
		</p>
		<!-- Text Editor HTML authored on AR: sanitized, never bound raw. -->
		<div
			v-else-if="descriptionHtml"
			class="choose-step__lead choose-step__rich"
			data-test="description"
			v-html="descriptionHtml"
		></div>
		<p v-if="connector.admin_note" class="choose-step__admin-note" data-test="admin-note">
			{{ connector.admin_note }}
		</p>

		<div v-if="mode === 'locked'" class="choose-step__callout" data-test="locked">
			<span class="lucide-lock choose-step__icon is-neutral" aria-hidden="true" />
			<span>
				<strong class="choose-step__callout-title">{{ lockLine }}</strong>
				{{ lockDetail }}
			</span>
		</div>

		<template v-else>
			<AppPicker
				v-if="apps.length > 1"
				:model-value="selected"
				:apps="apps"
				:title="title"
				:connector-icon="connector.icon || null"
				:disabled="busy"
				@update:model-value="emit('update:selected', $event)"
			/>
			<p v-if="!apps.length" class="choose-step__plain" data-test="no-apps">
				{{ __("This connector's apps couldn't be loaded.") }}
			</p>
			<p v-else-if="mode === 'none'" class="choose-step__plain" data-test="all-connected">
				{{ __("All {0} apps are connected.", [title]) }}
			</p>
			<template v-else>
				<AllowList :lines="allowLines" :vendor="vendor" />
				<KeyStep
					v-if="mode === 'key'"
					:model-value="apiKey"
					:key-help="connector.key_help || ''"
					:busy="busy"
					:disabled="!selected.length"
					@update:model-value="emit('update:apiKey', $event)"
					@submit="emit('submit-key', $event)"
				/>
				<p class="choose-step__callout">
					<span class="lucide-shield-check choose-step__icon" aria-hidden="true" />
					<span>{{ __("FAC shows you what it's about to send, change or delete, and waits for your OK.") }}</span>
				</p>
			</template>
		</template>
	</div>
</template>

<script setup>
import { computed } from "vue";
import { __ } from "@/utils/i18n";
import { renderConnectorDescription } from "@/utils/markdown";
import AllowList from "./AllowList.vue";
import AppPicker from "./AppPicker.vue";
import KeyStep from "./KeyStep.vue";
import { permissionsToAllow, requiredPlan, tileStateLine } from "../connectorState";

// The panel's first step: what the app is, which of the connector's apps to add, what the
// vendor will ask for, and (for a key connector) the key. No tool count: AR knows it only
// after sign-in, so it waits for Review.
const props = defineProps({
	// A list_connectors entry; a resumed sign-in's may hold only the slug.
	connector: { type: Object, required: true },
	// The app whose card opened the panel, or null.
	chosenApp: { type: Object, default: null },
	// "oauth" or "key" when there are apps to add, "none" when there are not, "locked" off-plan.
	mode: { type: String, required: true },
	title: { type: String, required: true },
	vendor: { type: String, required: true },
	selected: { type: Array, default: () => [] },
	apiKey: { type: String, default: "" },
	busy: { type: Boolean, default: false },
});

const emit = defineEmits(["update:selected", "update:apiKey", "submit-key"]);

const apps = computed(() => props.connector.apps || []);
const descriptionHtml = computed(() => renderConnectorDescription(props.connector.description));
const allowLines = computed(() => permissionsToAllow(props.connector, props.selected));

const lockLine = computed(() => tileStateLine(props.connector));
const lockDetail = computed(() => {
	const name = props.chosenApp?.app_name || props.title;
	const plan = requiredPlan(props.connector.plan_reason);
	return plan
		? __("{0} needs the {1} plan. Your current plan doesn't include it.", [name, plan])
		: __("Your current plan doesn't include {0}.", [name]);
});
</script>

<style scoped>
.choose-step {
	display: flex;
	flex-direction: column;
	gap: 18px;
}

.choose-step__lead {
	margin: 0;
	font-size: 14px;
	line-height: 1.55;
	color: var(--ql-text-secondary);
}

.choose-step__rich :deep(p) {
	margin: 0 0 0.5em;
}

.choose-step__rich :deep(p:last-child) {
	margin-bottom: 0;
}

.choose-step__rich :deep(a) {
	color: var(--ql-accent);
}

.choose-step__admin-note {
	margin: 0;
	padding: 10px 12px;
	border: 1px solid var(--ql-border);
	border-radius: 10px;
	background: var(--ql-subtle);
	font-size: 13px;
	line-height: 1.5;
	color: var(--ql-text);
}

.choose-step__plain {
	margin: 0;
	font-size: 14px;
	color: var(--ql-text-secondary);
}

.choose-step__callout {
	display: flex;
	align-items: flex-start;
	gap: 10px;
	margin: 0;
	padding: 10px 12px;
	border-radius: 10px;
	background: var(--ql-subtle);
	font-size: 13px;
	line-height: 1.5;
	color: var(--ql-text-secondary);
}

.choose-step__callout-title {
	display: block;
	font-weight: 600;
	color: var(--ql-text);
}

.choose-step__icon {
	flex: none;
	width: 16px;
	height: 16px;
	margin-top: 1px;
	color: var(--ql-accent);
}

.choose-step__icon.is-neutral {
	color: var(--ql-text-secondary);
}
</style>
