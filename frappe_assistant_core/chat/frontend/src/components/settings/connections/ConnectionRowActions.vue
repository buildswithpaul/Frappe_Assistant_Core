<template>
	<div class="row-actions" @click.stop>
		<!-- A broken sign-in has nothing to switch on: its fix stands where the switch would. -->
		<Button
			v-if="showFix"
			variant="solid"
			size="sm"
			icon-left="lucide-refresh-cw"
			class="row-actions__fix"
			data-test="reconnect"
			:disabled="busy"
			@click="$emit('action', 'reconnect')"
		>
			{{ __("Sign in again") }}
		</Button>
		<!-- The managed site is always on: nothing to switch. -->
		<Switch
			v-else-if="!connection.managed"
			:model-value="enabled"
			:disabled="busy"
			:aria-label="__('Use {0}', [connection.server_name])"
			data-test="enabled-switch"
			@update:model-value="$emit('action', 'toggle')"
		/>
		<ActionsMenu
			:items="menuItems"
			:label="__('Actions for {0}', [connection.server_name])"
			:disabled="busy"
			@select="(key) => $emit('action', key)"
		/>
		<span class="row-actions__chevron lucide-chevron-right" aria-hidden="true" data-test="chevron" />
	</div>
</template>

<script setup>
import { computed } from "vue";
import { Button, Switch } from "frappe-ui";
import { __ } from "@/utils/i18n";
import ActionsMenu from "./ActionsMenu.vue";
import { connectionMenuItems } from "./connectionMenu";

// Clicks here must not open the detail view; the chevron alone says the row does.
const props = defineProps({
	connection: { type: Object, required: true },
	enabled: { type: Boolean, required: true },
	// Whether the edit form can serve this row (decided by the card).
	handEntered: { type: Boolean, default: false },
	// The row's sign-in expired and this row owns the fix (inside a group, its header does).
	showFix: { type: Boolean, default: false },
	busy: { type: Boolean, default: false },
});

// One of toggle | edit | remove | test | reconnect; the card re-emits it with the server name.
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
	display: flex;
	flex: none;
	align-items: center;
	gap: var(--ql-space-2);
}

/* Where the actions get a line of their own (a phone), the fix leads and the rest sit at the end. */
.row-actions__fix {
	margin-right: auto;
}

.row-actions__chevron {
	flex: none;
	font-size: 16px;
	color: var(--ql-text-secondary);
}
</style>
