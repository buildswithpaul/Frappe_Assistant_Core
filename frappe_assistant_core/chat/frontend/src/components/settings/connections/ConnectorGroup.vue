<template>
	<section class="connector-group" data-test="connector-group">
		<header class="connector-group__head">
			<h3 class="connector-group__heading">
				<button
					type="button"
					class="connector-group__toggle"
					:aria-expanded="open ? 'true' : 'false'"
					:aria-controls="rowsId"
					data-test="group-toggle"
					@click="open = !open"
				>
					<span class="connector-group__chevron" :class="{ 'is-open': open }" aria-hidden="true">›</span>
					<ConnectorLogo :icon="icon" :title="title" :size="24" />
					<span class="connector-group__title">{{ title }}</span>
					<span
						class="connector-group__summary"
						:class="{ 'is-attention': attentionCount }"
						data-test="group-summary"
					>
						{{ summary }}
					</span>
				</button>
			</h3>
			<RowMenu
				:items="menuItems"
				:label="__('Actions for {0}', [title])"
				:disabled="busy"
				@select="onSelect"
			/>
		</header>
		<div v-show="open" :id="rowsId" class="connector-group__rows" data-test="group-rows">
			<slot />
		</div>
	</section>
</template>

<script setup>
import { computed, ref, useId, watch } from "vue";
import { __ } from "@/utils/i18n";
import ConnectorLogo from "./catalog/ConnectorLogo.vue";
import RowMenu from "./RowMenu.vue";
import { isEnabled, needsAttention, needsReauth } from "./detail/connectionStatus";

const props = defineProps({
	title: { type: String, required: true },
	icon: { type: String, default: null },
	rows: { type: Array, required: true },
	busy: { type: Boolean, default: false },
});

const emit = defineEmits(["reconnect", "remove"]);

const rowsId = `connector-group-rows-${useId()}`;

const reconnectRow = computed(() => props.rows.find(needsReauth));
const attentionCount = computed(() => props.rows.filter(needsAttention).length);
const offCount = computed(() => props.rows.filter((row) => !isEnabled(row)).length);

// A group that needs the user opens itself; a healthy one stays folded.
const open = ref(attentionCount.value > 0);
watch(attentionCount, (count, before) => {
	if (count > before) open.value = true;
});

// "All connected" only when every app is on and none needs the person; otherwise name what is off.
const summary = computed(() => {
	if (attentionCount.value === 1) return __("1 needs attention");
	if (attentionCount.value) return __("{0} need attention", [attentionCount.value]);
	if (offCount.value) return __("{0} apps · {1} off", [props.rows.length, offCount.value]);
	return __("{0} apps · all connected", [props.rows.length]);
});

// Reconnect is offered only when a row needs it; AR reconnects the whole grant from any one row.
const menuItems = computed(() => [
	...(reconnectRow.value ? [{ key: "group-reconnect", label: __("Reconnect") }] : []),
	{ key: "group-remove", label: __("Remove"), danger: true },
]);

function onSelect(key) {
	if (key === "group-reconnect") emit("reconnect", reconnectRow.value?.server_name);
	else emit("remove", props.rows.map((row) => row.server_name));
}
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
	min-width: 0;
	font-size: 0.9375rem;
	font-weight: 600;
	color: var(--ql-text);
}

.connector-group__heading {
	flex: 1;
	min-width: 0;
	margin: 0;
}

.connector-group__toggle {
	display: flex;
	width: 100%;
	align-items: center;
	gap: var(--ql-space-3);
	min-width: 0;
	padding: 0;
	border: none;
	background: none;
	font: inherit;
	text-align: left;
	cursor: pointer;
}

.connector-group__toggle:focus-visible {
	outline: 2px solid var(--ql-accent);
	outline-offset: 2px;
	border-radius: var(--ql-radius-sm);
}

.connector-group__chevron {
	display: inline-block;
	width: 1rem;
	font-size: 1.125rem;
	line-height: 1;
	color: var(--ql-text-secondary);
	transition: transform 0.12s ease;
}

.connector-group__chevron.is-open {
	transform: rotate(90deg);
}

.connector-group__summary {
	margin-left: auto;
	font-size: 0.8125rem;
	color: var(--ql-text-secondary);
	white-space: nowrap;
}

.connector-group__summary.is-attention {
	color: var(--ql-warning);
}

@media (prefers-reduced-motion: reduce) {
	.connector-group__chevron {
		transition: none;
	}
}

.connector-group__rows > * + * {
	border-top: 1px solid var(--ql-border);
}
</style>
