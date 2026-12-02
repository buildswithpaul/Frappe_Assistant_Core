<template>
	<header class="detail-header" data-test="detail-header">
		<ConnectorLogo v-bind="logo" :size="48" />
		<div class="detail-header__identity">
			<div class="detail-header__line">
				<h2 class="detail-header__name">{{ connection.server_name }}</h2>
				<Badge :theme="theme" size="sm" data-test="status">
					<template #prefix><span class="detail-header__dot" aria-hidden="true" /></template>
					{{ label }}
				</Badge>
			</div>
			<p class="detail-header__host" :title="connection.endpoint_url" data-test="host">{{ host }}</p>
		</div>

		<Button
			v-if="reauth"
			variant="solid"
			icon-left="lucide-refresh-cw"
			class="detail-header__action"
			data-test="reconnect"
			:disabled="busy"
			@click="$emit('reconnect', connection.server_name)"
		>
			{{ __("Sign in again") }}
		</Button>
	</header>
</template>

<script setup>
import { computed } from "vue";
import { Badge, Button } from "frappe-ui";
import { __ } from "@/utils/i18n";
import ConnectorLogo from "../catalog/ConnectorLogo.vue";
import { rowLogo } from "../connectorGroups";
import { endpointHost, needsReauth, statusClass, statusLabel } from "./connectionStatus";
import { STATUS_THEMES } from "./statusThemes";

// The app's 48 px logo, its name and health, and the one action that fixes a broken sign-in.
const props = defineProps({
	connection: { type: Object, required: true },
	// The catalog, for the logo; empty when it is still loading, failed, or no longer lists this app.
	connectors: { type: Array, default: () => [] },
	busy: { type: Boolean, default: false },
});

defineEmits(["reconnect"]);

const logo = computed(() => rowLogo(props.connection, props.connectors));
const host = computed(() => endpointHost(props.connection));
const label = computed(() => statusLabel(props.connection));
const theme = computed(() => STATUS_THEMES[statusClass(props.connection)] || "gray");
const reauth = computed(() => needsReauth(props.connection));
</script>

<style scoped>
.detail-header {
	display: flex;
	align-items: center;
	gap: var(--ql-space-4);
}

.detail-header__identity {
	flex: 1;
	min-width: 0;
}

.detail-header__line {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 4px var(--ql-space-2);
}

.detail-header__name {
	margin: 0;
	font-family: var(--ql-font-display, Georgia, "Source Serif 4", serif);
	font-size: 24px;
	line-height: 1.15;
	letter-spacing: -0.01em;
	color: var(--ql-text);
	overflow-wrap: anywhere;
}

.detail-header__host {
	margin: 3px 0 0;
	font-size: 0.8125rem;
	color: var(--ql-text-secondary);
	overflow-wrap: anywhere;
}

.detail-header__dot {
	width: 6px;
	height: 6px;
	border-radius: 50%;
	background: currentColor;
}

.detail-header__action {
	flex: none;
}

@media (max-width: 640px) {
	.detail-header {
		flex-wrap: wrap;
	}
}
</style>
