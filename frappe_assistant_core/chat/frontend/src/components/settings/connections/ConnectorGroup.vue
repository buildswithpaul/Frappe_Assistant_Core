<template>
	<section class="connector-group" data-test="connector-group">
		<header class="connector-group__head">
			<img
				v-if="icon && !iconFailed"
				:src="icon"
				alt=""
				class="connector-group__icon"
				data-test="group-icon"
				@error="iconFailed = true"
			/>
			<span v-else class="connector-group__icon is-letter" aria-hidden="true" data-test="group-letter">
				{{ initial }}
			</span>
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
import { computed, ref } from "vue";
import { __ } from "@/utils/i18n";
import { needsReauth } from "./detail/connectionStatus";

const props = defineProps({
	title: { type: String, required: true },
	icon: { type: String, default: null },
	rows: { type: Array, required: true },
	busy: { type: Boolean, default: false },
});

defineEmits(["reconnect", "remove"]);

const iconFailed = ref(false);
const reconnectRow = computed(() => props.rows.find(needsReauth));
const initial = computed(() => (props.title || "?").charAt(0).toUpperCase());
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

.connector-group__icon {
	width: 24px;
	height: 24px;
	flex-shrink: 0;
	border-radius: var(--ql-radius-sm);
	object-fit: contain;
}

.connector-group__icon.is-letter {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	background: var(--ql-border);
	font-size: 0.75rem;
	font-weight: 600;
	color: var(--ql-text-secondary);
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
