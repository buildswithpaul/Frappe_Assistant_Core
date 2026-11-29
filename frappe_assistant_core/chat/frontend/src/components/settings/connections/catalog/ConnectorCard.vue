<template>
	<article class="connector-card" :class="`is-${state}`" data-test="connector-card">
		<div class="connector-card__head">
			<img
				v-if="connector.icon && !iconFailed"
				:src="connector.icon"
				alt=""
				class="connector-card__icon"
				data-test="connector-icon"
				@error="iconFailed = true"
			/>
			<span v-else class="connector-card__icon is-letter" aria-hidden="true" data-test="connector-letter">
				{{ initial }}
			</span>
			<div class="connector-card__identity">
				<h4 class="connector-card__title">{{ connector.title }}</h4>
				<p v-if="connector.publisher" class="connector-card__publisher">{{ connector.publisher }}</p>
			</div>
			<span v-if="badge" class="connector-card__badge" data-test="release-badge">{{ badge }}</span>
		</div>

		<p v-if="connector.short_description" class="connector-card__summary">
			{{ connector.short_description }}
		</p>

		<div class="connector-card__foot">
			<span v-if="state === 'connected'" class="connector-card__status" data-test="connected-status">
				{{ connectedLabel }}
			</span>
			<span v-else-if="state === 'locked'" class="connector-card__status" data-test="locked-reason">
				{{ lockedReason }}
			</span>
			<button
				v-if="actionLabel"
				type="button"
				class="connector-card__action"
				data-test="connector-action"
				:disabled="state === 'locked'"
				@click="$emit('open', connector)"
			>
				{{ actionLabel }}
			</button>
		</div>
	</article>
</template>

<script setup>
import { computed, ref } from "vue";
import { __ } from "@/utils/i18n";
import { cardState, connectedCount, hasAppsToAdd, releaseBadge, requiredPlan } from "./connectorState";

const props = defineProps({
	connector: { type: Object, required: true },
});

defineEmits(["open"]);

const iconFailed = ref(false);

const state = computed(() => cardState(props.connector));
const badge = computed(() => releaseBadge(props.connector));
const initial = computed(() => (props.connector.title || "?").trim().charAt(0).toUpperCase());

const connectedLabel = computed(() => {
	const count = connectedCount(props.connector);
	return count === 1 ? __("Connected · 1 app") : __("Connected · {0} apps", [count]);
});

// AR's plan_reason is a machine payload, never shown as is.
const lockedReason = computed(() => {
	const plan = requiredPlan(props.connector.plan_reason);
	return plan ? __("Available on {0}", [plan]) : __("Not on your plan");
});

// A connected card offers more only while some app is left to add.
const actionLabel = computed(() => {
	if (state.value !== "connected") return __("Connect");
	return hasAppsToAdd(props.connector) ? __("Add more apps") : "";
});
</script>

<style scoped>
.connector-card {
	display: flex;
	flex-direction: column;
	gap: var(--ql-space-3);
	padding: var(--ql-space-4);
	border: 1px solid var(--ql-border);
	border-radius: var(--ql-radius-lg);
	background: var(--ql-surface);
}

.connector-card.is-locked {
	background: var(--ql-subtle);
}

.connector-card__head {
	display: flex;
	align-items: center;
	gap: var(--ql-space-3);
	min-width: 0;
}

.connector-card__icon {
	flex: none;
	width: 2rem;
	height: 2rem;
	border-radius: var(--ql-radius-md);
	object-fit: contain;
}

.connector-card__icon.is-letter {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	background: var(--ql-subtle);
	border: 1px solid var(--ql-border);
	font-size: 0.875rem;
	font-weight: 600;
	color: var(--ql-text-secondary);
}

.connector-card__identity {
	flex: 1;
	min-width: 0;
}

.connector-card__title {
	margin: 0;
	overflow: hidden;
	font-size: 0.875rem;
	font-weight: 600;
	text-overflow: ellipsis;
	white-space: nowrap;
	color: var(--ql-text);
}

.connector-card__publisher {
	margin: 0;
	font-size: 0.75rem;
	color: var(--ql-text-muted);
}

.connector-card__badge {
	flex: none;
	padding: 1px 6px;
	border: 1px solid var(--ql-border);
	border-radius: 999px;
	font-size: 0.6875rem;
	font-weight: 500;
	color: var(--ql-text-secondary);
}

.connector-card__summary {
	flex: 1;
	margin: 0;
	font-size: 0.8125rem;
	line-height: 1.5;
	color: var(--ql-text-secondary);
}

.connector-card__foot {
	display: flex;
	align-items: center;
	gap: var(--ql-space-3);
}

.connector-card__status {
	flex: 1;
	min-width: 0;
	overflow-wrap: anywhere;
	font-size: 0.75rem;
	color: var(--ql-text-muted);
}

.connector-card__action {
	margin-left: auto;
	flex: none;
	padding: 5px 12px;
	border: 1px solid var(--ql-border);
	border-radius: var(--ql-radius-sm);
	background: var(--ql-surface);
	font: inherit;
	font-size: 0.8125rem;
	color: var(--ql-text);
	cursor: pointer;
}

.connector-card__action:hover:not(:disabled) {
	border-color: var(--ql-accent);
	color: var(--ql-accent);
}

.connector-card__action:disabled {
	cursor: not-allowed;
	opacity: 0.55;
}
</style>
