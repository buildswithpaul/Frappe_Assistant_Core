<template>
	<div class="sheet-review" data-test="sheet-review">
		<ul class="sheet-review__apps">
			<li
				v-for="app in apps"
				:key="app.app_key"
				class="sheet-review__app"
				:class="{ 'is-refused': !app.granted }"
				:data-test="`review-${app.app_key}`"
			>
				<span class="sheet-review__name">{{ app.app_name }}</span>
				<span v-if="app.granted" class="sheet-review__detail">{{ toolsLabel(app.tool_count || 0) }}</span>
				<span v-else class="sheet-review__detail" data-test="not-granted">
					{{ notGrantedLabel(app) }}
				</span>
			</li>
		</ul>

		<p class="sheet-review__cost" data-test="context-cost">
			{{ __("Adds {0} to every conversation.", [toolsLabel(toolCount)]) }}
		</p>

		<button
			type="button"
			class="sheet-review__add"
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
// tool_count }. An app whose scopes were not all granted is not added.
const props = defineProps({
	apps: { type: Array, default: () => [] },
	saving: { type: Boolean, default: false },
});

defineEmits(["add"]);

const toolCount = computed(() => grantedToolCount(props.apps));
const anyGranted = computed(() => props.apps.some((app) => app.granted));

const toolsLabel = (count) => (count === 1 ? __("1 tool") : __("{0} tools", [count]));

function notGrantedLabel(app) {
	const scopes = (app.missing_scopes || []).join(", ");
	return scopes
		? __("Not added — needs {0}", [scopes])
		: __("Not added — the sign-in did not grant access");
}
</script>

<style scoped>
.sheet-review {
	display: flex;
	flex-direction: column;
	gap: var(--ql-space-3);
}

.sheet-review__apps {
	display: flex;
	flex-direction: column;
	margin: 0;
	padding: 0;
	list-style: none;
	border: 1px solid var(--ql-border);
	border-radius: var(--ql-radius-md);
}

.sheet-review__app {
	display: flex;
	align-items: baseline;
	gap: var(--ql-space-3);
	padding: 8px 12px;
	font-size: 0.875rem;
	color: var(--ql-text);
}

.sheet-review__app + .sheet-review__app {
	border-top: 1px solid var(--ql-border);
}

.sheet-review__app.is-refused {
	color: var(--ql-text-muted);
}

.sheet-review__name {
	flex: 1;
	min-width: 0;
}

.sheet-review__detail {
	font-size: 0.75rem;
	color: var(--ql-text-muted);
	text-align: right;
}

.sheet-review__cost {
	margin: 0;
	font-size: 0.8125rem;
	color: var(--ql-text-secondary);
}

.sheet-review__add {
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

.sheet-review__add:disabled {
	cursor: not-allowed;
	opacity: 0.55;
}
</style>
