<template>
	<!-- Clicks here must not open the detail view. -->
	<div class="row-actions" :class="{ 'row-actions--compact': compact }" @click.stop>
		<RowMenu
			v-if="compact"
			:items="menuItems"
			:label="__('Actions for {0}', [connection.server_name])"
			:disabled="busy"
			@select="(key) => $emit('action', key)"
		/>
		<template v-else>
			<!-- Test comes last so it forms one aligned column down the ledger; Remove is not a peer of Test. -->
			<template v-if="!connection.managed">
				<button
					type="button"
					class="row-actions__link"
					data-test="toggle"
					:disabled="busy"
					@click="$emit('action', 'toggle')"
				>
					{{ enabled ? __("Disable") : __("Enable") }}
				</button>
				<!-- Only the hand-entered kinds have anything left to edit: a wizard-built
				     connection discovered its own authentication and owns its tokens. -->
				<button
					v-if="handEntered"
					type="button"
					class="row-actions__link"
					data-test="edit"
					:disabled="busy"
					@click="$emit('action', 'edit')"
				>
					{{ __("Edit") }}
				</button>
				<button
					type="button"
					class="row-actions__link row-actions__link--danger"
					data-test="remove"
					:disabled="busy"
					@click="$emit('action', 'remove')"
				>
					{{ __("Remove") }}
				</button>
				<span class="row-actions__divider" aria-hidden="true"></span>
			</template>
			<button
				type="button"
				class="row-actions__test"
				data-test="test"
				:disabled="busy"
				@click="$emit('action', 'test')"
			>
				{{ __("Test") }}
			</button>
		</template>
	</div>
</template>

<script setup>
import { computed } from "vue";
import { __ } from "@/utils/i18n";
import RowMenu from "./RowMenu.vue";
import { connectionMenuItems } from "./connectionMenu";

const props = defineProps({
	connection: { type: Object, required: true },
	enabled: { type: Boolean, required: true },
	// Whether the edit form can serve this row (decided by the card).
	handEntered: { type: Boolean, default: false },
	compact: { type: Boolean, default: false },
	busy: { type: Boolean, default: false },
});

// One of toggle | edit | remove | test; the card re-emits it with the server name.
defineEmits(["action"]);

const menuItems = computed(() =>
	connectionMenuItems({
		managed: Boolean(props.connection.managed),
		enabled: props.enabled,
		handEntered: props.handEntered,
	})
);
</script>

<style scoped>
.row-actions {
	grid-area: actions;
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: var(--ql-space-2);
	justify-content: flex-end;
}

.row-actions__test {
	padding: 5px 11px;
	border: 1px solid var(--ql-border);
	border-radius: var(--ql-radius-sm);
	background: var(--ql-surface);
	font: inherit;
	font-size: 0.8125rem;
	color: var(--ql-text-secondary);
	cursor: pointer;
	transition: border-color 0.12s ease, color 0.12s ease;
}

.row-actions__test:hover:not(:disabled) {
	border-color: var(--ql-border-hover);
	color: var(--ql-text);
}

.row-actions__divider {
	width: 1px;
	height: 18px;
	margin: 0 var(--ql-space-1);
	background: var(--ql-border);
}

.row-actions__link {
	padding: 5px 2px;
	border: none;
	background: none;
	font: inherit;
	font-size: 0.75rem;
	color: var(--ql-text-secondary);
	cursor: pointer;
	transition: color 0.12s ease;
}

.row-actions__link:hover:not(:disabled) {
	color: var(--ql-text);
}

.row-actions__link--danger:hover:not(:disabled) {
	color: var(--ql-danger);
}

.row-actions__test:disabled,
.row-actions__link:disabled {
	opacity: 0.45;
	cursor: default;
}

@media (prefers-reduced-motion: reduce) {
	.row-actions__test,
	.row-actions__link {
		transition: none;
	}
}

@media (max-width: 640px) {
	/* The full row's actions drop under it; a compact row's ⋯ stays on the row's right edge. */
	.row-actions:not(.row-actions--compact) {
		justify-content: flex-start;
	}
}
</style>
