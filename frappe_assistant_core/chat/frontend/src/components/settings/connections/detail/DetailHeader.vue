<template>
	<header class="detail-header" data-test="detail-header">
		<div class="detail-header__identity">
			<h2 class="detail-header__name">{{ connection.server_name }}</h2>
			<p class="detail-header__meta">
				<span :title="connection.endpoint_url" data-test="host">{{ host }}</span>
				<span class="detail-header__sep" aria-hidden="true"></span>
				<span class="detail-header__status" :class="badgeClass" data-test="status">
					<span class="detail-header__dot" aria-hidden="true"></span>{{ label }}
				</span>
			</p>
		</div>

		<div class="detail-header__actions">
			<button
				v-if="reauth"
				type="button"
				class="detail-header__action"
				data-test="reconnect"
				:disabled="busy"
				@click="$emit('reconnect', connection.server_name)"
			>
				Reconnect
			</button>
			<button
				v-if="!connection.managed"
				type="button"
				class="detail-header__action detail-header__action--danger"
				data-test="remove"
				:disabled="busy"
				@click="$emit('remove', connection.server_name)"
			>
				Remove
			</button>
		</div>
	</header>
</template>

<script setup>
import { computed } from "vue";
import {
	endpointHost,
	needsReauth,
	statusClass,
	statusLabel,
} from "./connectionStatus";

const props = defineProps({
	connection: { type: Object, required: true },
	busy: { type: Boolean, default: false },
});

defineEmits(["reconnect", "remove"]);

const host = computed(() => endpointHost(props.connection));
const label = computed(() => statusLabel(props.connection));
const badgeClass = computed(() => statusClass(props.connection));
const reauth = computed(() => needsReauth(props.connection));
</script>

<style scoped>
.detail-header {
	display: flex;
	align-items: flex-start;
	justify-content: space-between;
	gap: var(--ql-space-4);
}

.detail-header__name {
	margin: 0;
	font-family: var(--ql-font-display, Georgia, "Source Serif 4", serif);
	font-size: 22px;
	line-height: 1.15;
	letter-spacing: -0.01em;
	color: var(--ql-text);
}

.detail-header__meta {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: var(--ql-space-2);
	margin: 3px 0 0;
	font-size: 0.75rem;
	color: var(--ql-text-muted);
}

.detail-header__sep {
	width: 2px;
	height: 2px;
	border-radius: 50%;
	background: currentColor;
	opacity: 0.5;
}

.detail-header__status {
	display: inline-flex;
	align-items: center;
	gap: 5px;
}

.detail-header__dot {
	width: 6px;
	height: 6px;
	border-radius: 50%;
	background: currentColor;
}

.detail-header__status.is-active {
	color: var(--ql-success);
}

.detail-header__status.is-error {
	color: var(--ql-danger);
}

.detail-header__status.is-token-expired {
	color: var(--ql-warning);
}

.detail-header__actions {
	display: flex;
	flex-shrink: 0;
	gap: var(--ql-space-2);
}

.detail-header__action {
	padding: 6px 12px;
	border: 1px solid var(--ql-border);
	border-radius: var(--ql-radius-sm);
	background: none;
	font: inherit;
	font-size: 0.8125rem;
	color: var(--ql-text-secondary);
	cursor: pointer;
}

.detail-header__action:hover:not(:disabled) {
	border-color: var(--ql-border-hover);
	color: var(--ql-text);
}

.detail-header__action--danger {
	color: var(--ql-danger);
}

.detail-header__action:disabled {
	opacity: 0.5;
	cursor: default;
}
</style>
