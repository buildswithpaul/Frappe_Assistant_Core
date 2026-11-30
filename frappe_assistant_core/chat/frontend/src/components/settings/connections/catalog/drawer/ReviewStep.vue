<template>
	<div class="review-step" data-test="review-step">
		<ul class="review-step__apps">
			<li
				v-for="app in apps"
				:key="app.app_key"
				class="review-step__app"
				:class="{ 'is-refused': !app.granted }"
				:data-test="`review-${app.app_key}`"
			>
				<span class="review-step__name">{{ app.app_name }}</span>
				<span v-if="app.granted" class="review-step__detail">{{ toolsLabel(app.tool_count || 0) }}</span>
				<span v-else class="review-step__detail" data-test="not-granted">
					{{ __("{0} didn't grant all the access this app needs", [vendor]) }}
				</span>
			</li>
		</ul>

		<p class="review-step__cost" data-test="context-cost">
			{{ __("Adds {0} to every conversation.", [toolsLabel(toolCount)]) }}
		</p>

		<button
			type="button"
			class="review-step__add"
			data-test="add"
			:disabled="saving || !anyGranted"
			@click="$emit('add')"
		>
			{{ saving ? __("Adding…") : __("Add") }}
		</button>
	</div>
</template>

<script setup>
import { computed } from "vue";
import { __ } from "@/utils/i18n";
import { grantedToolCount } from "../connectorState";

// A connector session's apps: { app_key, app_name, granted, missing_scopes,
// tool_count }. An app whose scopes were not all granted is not added; its
// missing scopes are raw OAuth URLs, so the line names the vendor instead.
const props = defineProps({
	apps: { type: Array, default: () => [] },
	// Who ran the sign-in: the connector's publisher, else its title.
	vendor: { type: String, default: "" },
	saving: { type: Boolean, default: false },
});

defineEmits(["add"]);

const toolCount = computed(() => grantedToolCount(props.apps));
const anyGranted = computed(() => props.apps.some((app) => app.granted));

const toolsLabel = (count) => (count === 1 ? __("1 tool") : __("{0} tools", [count]));
</script>

<style scoped>
.review-step {
	display: flex;
	flex-direction: column;
	gap: var(--ql-space-3);
}

.review-step__apps {
	display: flex;
	flex-direction: column;
	margin: 0;
	padding: 0;
	list-style: none;
	border: 1px solid var(--ql-border);
	border-radius: var(--ql-radius-md);
}

.review-step__app {
	display: flex;
	align-items: baseline;
	gap: var(--ql-space-3);
	padding: 8px 12px;
	font-size: 0.875rem;
	color: var(--ql-text);
}

.review-step__app + .review-step__app {
	border-top: 1px solid var(--ql-border);
}

.review-step__app.is-refused {
	color: var(--ql-text-muted);
}

.review-step__name {
	flex: 1;
	min-width: 0;
}

.review-step__detail {
	font-size: 0.75rem;
	color: var(--ql-text-muted);
	text-align: right;
}

.review-step__cost {
	margin: 0;
	font-size: 0.8125rem;
	color: var(--ql-text-secondary);
}

.review-step__add {
	align-self: flex-start;
	padding: 7px 14px;
	border: 1px solid var(--ql-accent);
	border-radius: var(--ql-radius-sm);
	background: var(--ql-accent);
	font: inherit;
	font-size: 0.8125rem;
	color: var(--ql-surface);
	cursor: pointer;
}

.review-step__add:disabled {
	cursor: not-allowed;
	opacity: 0.55;
}
</style>
