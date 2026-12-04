<template>
	<section class="connector-group" :class="{ 'needs-attention': attentionCount }" data-test="connector-group" :data-slug="slug">
		<header class="connector-group__head">
			<ConnectorLogo :icon="icon" :title="title" :size="40" />
			<div class="connector-group__text">
				<div class="connector-group__identity">
					<h3 class="connector-group__title">{{ title }}</h3>
					<Badge :theme="health.theme" size="sm" data-test="group-health">
						<template #prefix><span :class="health.icon" class="connector-group__health-icon" aria-hidden="true" /></template>
						{{ health.label }}
					</Badge>
				</div>
				<p class="connector-group__summary" data-test="group-summary">{{ summary }}</p>
			</div>
			<!-- One fix for the whole group: AR signs the shared grant in again from any of its rows. -->
			<Button
				v-if="reconnectRow"
				variant="solid"
				size="sm"
				icon-left="lucide-refresh-cw"
				class="connector-group__action"
				data-test="group-reconnect"
				:disabled="busy"
				@click="emit('reconnect', reconnectRow.server_name)"
			>
				{{ __("Sign in again") }}
			</Button>
			<Button
				v-else-if="canAdd"
				variant="ghost"
				size="sm"
				icon-left="lucide-plus"
				class="connector-group__action"
				data-test="group-add"
				:disabled="busy"
				@click="emit('add')"
			>
				{{ __("Add an app") }}
			</Button>
			<ActionsMenu
				:items="menuItems"
				:label="__('Actions for {0}', [title])"
				:disabled="busy"
				@select="emit('remove', rows.map((row) => row.server_name))"
			/>
		</header>
		<div class="connector-group__rows" data-test="group-rows">
			<slot />
		</div>
	</section>
</template>

<script setup>
import { computed } from "vue";
import { Badge, Button } from "frappe-ui";
import { __ } from "@/utils/i18n";
import ActionsMenu from "./ActionsMenu.vue";
import ConnectorLogo from "./catalog/ConnectorLogo.vue";
import { isEnabled, needsAttention, needsReauth } from "./detail/connectionStatus";

// A catalog connector with several connected apps: one card, one sign-in, the apps as its rows.
const props = defineProps({
	// The connector's slug: the page finds this card again by it when focus has to come back.
	slug: { type: String, default: "" },
	title: { type: String, required: true },
	icon: { type: String, default: null },
	rows: { type: Array, required: true },
	busy: { type: Boolean, default: false },
	// The catalog still lists an app of this connector that is not connected yet.
	canAdd: { type: Boolean, default: false },
});

// "add" opens the add panel on this connector with no app chosen, so it ticks the operator's defaults.
const emit = defineEmits(["reconnect", "remove", "add"]);

const reconnectRow = computed(() => props.rows.find(needsReauth));
const attentionCount = computed(() => props.rows.filter(needsAttention).length);
const offCount = computed(() => props.rows.filter((row) => !isEnabled(row)).length);

const health = computed(() => {
	if (reconnectRow.value) return { theme: "amber", icon: "lucide-triangle-alert", label: __("Sign in again") };
	if (attentionCount.value) return { theme: "amber", icon: "lucide-triangle-alert", label: __("Needs attention") };
	if (offCount.value === props.rows.length) return { theme: "gray", icon: "lucide-circle-pause", label: __("Off") };
	return { theme: "green", icon: "lucide-check", label: __("Working") };
});

// One line on the shared sign-in, then what needs the person, else what is switched off.
const summary = computed(() => {
	const apps = props.rows.length;
	if (attentionCount.value === 1) return __("{0} apps · one sign-in · 1 needs attention", [apps]);
	if (attentionCount.value) {
		return __("{0} apps · one sign-in · {1} need attention", [apps, attentionCount.value]);
	}
	if (offCount.value) return __("{0} apps · one sign-in · {1} off", [apps, offCount.value]);
	return __("{0} apps · one sign-in", [apps]);
});

const menuItems = computed(() => [{ key: "group-remove", label: __("Remove"), danger: true }]);
</script>

<style scoped>
.connector-group {
	border: 1px solid var(--ql-border);
	border-radius: 14px;
	background: var(--ql-surface);
	overflow: hidden;
}

/* An app that needs the person tints the whole card's edge amber. */
.connector-group.needs-attention {
	border-color: color-mix(in srgb, var(--ql-warning) 45%, var(--ql-border));
}

.connector-group__head {
	display: flex;
	align-items: center;
	gap: var(--ql-space-3);
	padding: var(--ql-space-4) var(--ql-space-4) 14px;
	border-bottom: 1px solid var(--ql-border);
}

.connector-group__text {
	flex: 1;
	min-width: 0;
}

.connector-group__identity {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 4px var(--ql-space-2);
}

.connector-group__title {
	margin: 0;
	font-size: 15px;
	font-weight: 600;
	line-height: 1.35;
	color: var(--ql-text);
}

.connector-group__health-icon {
	font-size: 12px;
}

.connector-group__summary {
	margin: 2px 0 0;
	font-size: 12.5px;
	line-height: 1.45;
	color: var(--ql-text-secondary);
}

.connector-group__rows > * + * {
	border-top: 1px solid var(--ql-border);
}

/* On a phone the header's button drops under the title, leaving the ⋯ beside it. */
@media (max-width: 640px) {
	.connector-group__head {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) auto;
		row-gap: 10px;
	}

	.connector-group__action {
		grid-row: 2;
		grid-column: 2 / 4;
		justify-self: start;
	}
}
</style>
