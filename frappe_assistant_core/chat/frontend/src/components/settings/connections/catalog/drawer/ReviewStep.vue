<template>
	<div class="review-step" data-test="review-step">
		<p class="review-step__lead" data-step-heading tabindex="-1">{{ lead }}</p>
		<ul class="review-step__apps">
			<li
				v-for="app in apps"
				:key="app.app_key"
				class="review-step__app"
				:class="{ 'is-refused': !app.granted }"
				:data-test="`review-${app.app_key}`"
			>
				<ConnectorLogo :icon="iconOf(app)" :fallback-icon="connectorIcon" :title="app.app_name" :size="28" />
				<span class="review-step__text">
					<span class="review-step__name">{{ app.app_name }}</span>
					<span v-if="app.granted" class="review-step__detail">{{ toolsLabel(app.tool_count || 0) }}</span>
					<span v-else class="review-step__detail" data-test="not-granted">
						{{ __("{0} didn't grant all the access this app needs", [vendor]) }}
					</span>
				</span>
				<Badge v-if="app.granted" theme="green" data-test="granted">
					<template #prefix><span class="lucide-check" aria-hidden="true" /></template>
					{{ __("Granted") }}
				</Badge>
			</li>
		</ul>

		<p class="review-step__note">
			<span class="lucide-info review-step__note-icon" aria-hidden="true" />
			<span>
				<span data-test="context-cost">{{ __("Adds {0} to every conversation.", [toolsLabel(toolCount)]) }}</span>
				{{ __("You can turn single tools off later.") }}
			</span>
		</p>
	</div>
</template>

<script setup>
import { computed } from "vue";
import { Badge } from "frappe-ui";
import { __ } from "@/utils/i18n";
import ConnectorLogo from "../ConnectorLogo.vue";
import { grantedToolCount } from "../connectorState";

// A connector session's apps: { app_key, app_name, granted, missing_scopes,
// tool_count }. An app whose scopes were not all granted is not added; its
// missing scopes are raw OAuth URLs, so the line names the vendor instead.
// The session carries no logos: each comes from the catalog's app of the same key.
const props = defineProps({
	apps: { type: Array, default: () => [] },
	// Who ran the sign-in: the connector's publisher, else its title.
	vendor: { type: String, default: "" },
	// The connector's apps as list_connectors gives them; [] until a resumed panel's catalog loads.
	catalogApps: { type: Array, default: () => [] },
	connectorIcon: { type: String, default: null },
});

const toolCount = computed(() => grantedToolCount(props.apps));

const lead = computed(() =>
	props.apps.every((app) => app.granted)
		? __("{0} granted what these apps need. Add them and FAC can use them in your next conversation.", [
				props.vendor,
			])
		: __("Apps {0} didn't grant are left out.", [props.vendor])
);

const iconOf = (app) => props.catalogApps.find((entry) => entry.app_key === app.app_key)?.icon || null;

const toolsLabel = (count) => (count === 1 ? __("1 tool") : __("{0} tools", [count]));
</script>

<style scoped>
.review-step {
	display: flex;
	flex-direction: column;
	gap: var(--ql-space-4);
}

.review-step__lead {
	margin: 0;
	font-size: 14px;
	line-height: 1.55;
	color: var(--ql-text-secondary);
}

.review-step__apps {
	margin: 0;
	padding: 0;
	list-style: none;
	border: 1px solid var(--ql-border);
	border-radius: 12px;
}

.review-step__app {
	display: flex;
	align-items: center;
	gap: 12px;
	padding: 10px 12px;
	font-size: 14px;
	color: var(--ql-text);
}

.review-step__app + .review-step__app {
	border-top: 1px solid var(--ql-border);
}

.review-step__text {
	display: flex;
	flex: 1;
	flex-direction: column;
	gap: 1px;
	min-width: 0;
}

.review-step__name {
	font-weight: 500;
}

.review-step__app.is-refused .review-step__name {
	color: var(--ql-text-secondary);
}

.review-step__detail {
	font-size: 12.5px;
	color: var(--ql-text-secondary);
}

.review-step__note {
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

.review-step__note-icon {
	flex: none;
	width: 16px;
	height: 16px;
	margin-top: 1px;
	color: var(--ql-accent);
}
</style>
