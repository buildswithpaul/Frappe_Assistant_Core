<template>
	<button
		type="button"
		class="connector-tile"
		:class="`is-${state}`"
		data-test="connector-tile"
		:data-slug="connector.slug"
		:aria-disabled="locked ? 'true' : undefined"
		@click="open"
	>
		<span class="connector-tile__head">
			<ConnectorLogo :icon="connector.icon" :title="connector.title" :size="40" />
			<span class="connector-tile__identity">
				<span class="connector-tile__title">{{ connector.title }}</span>
				<span v-if="connector.publisher" class="connector-tile__publisher">{{ connector.publisher }}</span>
			</span>
			<span v-if="badge" class="connector-tile__badge" data-test="release-badge">{{ badge }}</span>
		</span>

		<span v-if="connector.short_description" class="connector-tile__summary" data-test="tile-summary">
			{{ connector.short_description }}
		</span>

		<span v-if="stateLine" class="connector-tile__state" data-test="tile-state">{{ stateLine }}</span>
	</button>
</template>

<script setup>
import { computed } from "vue";
import ConnectorLogo from "./ConnectorLogo.vue";
import { cardState, releaseBadge, tileStateLine } from "./connectorState";

const props = defineProps({
	connector: { type: Object, required: true },
});

const emit = defineEmits(["open"]);

const state = computed(() => cardState(props.connector));
// Locked stays focusable (aria-disabled, not disabled) so keyboard and screen
// reader users still reach "Available on {plan}"; it just does nothing.
const locked = computed(() => state.value === "locked");

function open() {
	if (!locked.value) emit("open", props.connector);
}
const badge = computed(() => releaseBadge(props.connector));
const stateLine = computed(() => tileStateLine(props.connector));
</script>

<style scoped>
.connector-tile {
	display: flex;
	flex-direction: column;
	gap: var(--ql-space-3);
	min-width: 0;
	padding: var(--ql-space-4);
	border: 1px solid var(--ql-border);
	border-radius: var(--ql-radius-lg);
	background: var(--ql-surface);
	font: inherit;
	text-align: left;
	color: var(--ql-text);
	cursor: pointer;
	transition: border-color 0.12s ease, background-color 0.12s ease;
}

.connector-tile:hover:not(.is-locked) {
	border-color: var(--ql-border-hover);
	background: var(--ql-subtle);
}

.connector-tile:focus-visible {
	outline: 2px solid var(--ql-accent);
	outline-offset: 2px;
}

.connector-tile.is-locked {
	cursor: not-allowed;
	background: var(--ql-subtle);
}

.connector-tile.is-locked .connector-tile__head,
.connector-tile.is-locked .connector-tile__summary {
	opacity: 0.6;
}

.connector-tile__head {
	display: flex;
	align-items: center;
	gap: var(--ql-space-3);
	min-width: 0;
}

.connector-tile__identity {
	display: flex;
	flex: 1;
	flex-direction: column;
	min-width: 0;
}

.connector-tile__title {
	overflow: hidden;
	font-size: 0.875rem;
	font-weight: 600;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.connector-tile__publisher {
	overflow: hidden;
	font-size: 0.75rem;
	text-overflow: ellipsis;
	white-space: nowrap;
	color: var(--ql-text-muted);
}

.connector-tile__badge {
	flex: none;
	padding: 1px 6px;
	border: 1px solid var(--ql-border);
	border-radius: 999px;
	font-size: 0.6875rem;
	font-weight: 500;
	color: var(--ql-text-secondary);
}

.connector-tile__summary {
	display: -webkit-box;
	overflow: hidden;
	-webkit-box-orient: vertical;
	-webkit-line-clamp: 2;
	line-clamp: 2;
	font-size: 0.8125rem;
	line-height: 1.5;
	color: var(--ql-text-secondary);
}

.connector-tile__state {
	margin-top: auto;
	font-size: 0.75rem;
	color: var(--ql-text-muted);
}

.connector-tile.is-connected .connector-tile__state {
	color: var(--ql-success);
}
</style>
