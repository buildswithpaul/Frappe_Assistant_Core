<template>
	<section class="connector-group" data-test="connector-group">
		<header class="connector-group__head">
			<ConnectorLogo :icon="icon" :title="title" :size="24" />
			<h3 class="connector-group__title">{{ title }}</h3>
			<div class="connector-group__actions">
				<!-- Offered only when a row needs it; AR reconnects the whole grant from any one row. -->
				<button
					v-if="reconnectRow"
					type="button"
					class="connector-group__link"
					data-test="group-reconnect"
					:disabled="busy"
					@click="$emit('reconnect', reconnectRow.server_name)"
				>
					{{ __("Reconnect") }}
				</button>
				<button
					type="button"
					class="connector-group__link connector-group__link--danger"
					data-test="group-remove"
					:disabled="busy"
					@click="$emit('remove', rows.map((row) => row.server_name))"
				>
					{{ __("Remove") }}
				</button>
			</div>
		</header>
		<div class="connector-group__rows">
			<slot />
		</div>
	</section>
</template>

<script setup>
import { computed } from "vue";
import { __ } from "@/utils/i18n";
import ConnectorLogo from "./catalog/ConnectorLogo.vue";
import { needsReauth } from "./detail/connectionStatus";

const props = defineProps({
	title: { type: String, required: true },
	icon: { type: String, default: null },
	rows: { type: Array, required: true },
	busy: { type: Boolean, default: false },
});

defineEmits(["reconnect", "remove"]);

const reconnectRow = computed(() => props.rows.find(needsReauth));
</script>

<style scoped>
.connector-group__head {
	display: flex;
	align-items: center;
	gap: var(--ql-space-3);
	padding: var(--ql-space-3) var(--ql-space-4);
	background: var(--ql-surface);
	border-bottom: 1px solid var(--ql-border);
}

.connector-group__title {
	margin: 0;
	min-width: 0;
	font-size: 0.9375rem;
	font-weight: 600;
	color: var(--ql-text);
}

.connector-group__actions {
	display: flex;
	gap: var(--ql-space-3);
	margin-left: auto;
}

.connector-group__link {
	padding: 0;
	border: none;
	background: none;
	font: inherit;
	font-size: 0.8125rem;
	color: var(--ql-text-secondary);
	cursor: pointer;
}

.connector-group__link:hover:not(:disabled) {
	color: var(--ql-accent);
}

.connector-group__link--danger:hover:not(:disabled) {
	color: var(--ql-danger, var(--ql-accent));
}

.connector-group__link:disabled {
	opacity: 0.5;
	cursor: default;
}

.connector-group__rows > * + * {
	border-top: 1px solid var(--ql-border);
}
</style>
