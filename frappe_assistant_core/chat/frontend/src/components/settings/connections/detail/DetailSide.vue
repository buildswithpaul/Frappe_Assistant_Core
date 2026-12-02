<template>
	<aside class="detail-side" data-test="side-column">
		<section class="detail-side__card" data-test="side-status">
			<h3 class="detail-side__title">{{ __("Status") }}</h3>
			<Badge :theme="theme" size="sm">
				<template #prefix><span class="detail-side__dot" aria-hidden="true" /></template>
				{{ label }}
			</Badge>
			<p v-if="toolLine" class="detail-side__text" data-test="side-tools">{{ toolLine }}</p>
		</section>

		<section class="detail-side__card" data-test="side-signin">
			<h3 class="detail-side__title">{{ __("Sign-in") }}</h3>
			<p class="detail-side__text" data-test="signin-text">{{ signInText }}</p>
			<Button
				v-if="reauth"
				variant="solid"
				size="sm"
				icon-left="lucide-refresh-cw"
				data-test="signin-reconnect"
				:disabled="busy"
				@click="$emit('reconnect', connection.server_name)"
			>
				{{ __("Sign in again") }}
			</Button>
		</section>

		<!-- The page fills this with the access-level card, whichever tab is open. -->
		<slot name="access" />

		<section v-if="!connection.managed" class="detail-side__card" data-test="side-manage">
			<h3 class="detail-side__title">{{ __("Manage") }}</h3>
			<div class="detail-side__buttons">
				<Button variant="subtle" size="sm" data-test="toggle-enabled" :disabled="busy" @click="$emit('toggle', connection.server_name)">
					{{ enabled ? __("Disable") : __("Enable") }}
				</Button>
				<Button variant="subtle" theme="red" size="sm" data-test="remove" :disabled="busy" @click="$emit('remove', connection.server_name)">
					{{ __("Remove") }}
				</Button>
			</div>
		</section>
	</aside>
</template>

<script setup>
import { computed } from "vue";
import { Badge, Button } from "frappe-ui";
import { __ } from "@/utils/i18n";
import { isEnabled, needsReauth, statusClass, statusLabel } from "./connectionStatus";
import { STATUS_THEMES } from "./statusThemes";

// The detail page's right column: health, sign-in, then (from the Tools tab) the access level,
// then Disable and Remove. Props down, events up: the page owns what each action does.
const props = defineProps({
	connection: { type: Object, required: true },
	// The catalog, to name the connector this connection signs in with.
	connectors: { type: Array, default: () => [] },
	busy: { type: Boolean, default: false },
});

defineEmits(["reconnect", "toggle", "remove"]);

const enabled = computed(() => isEnabled(props.connection));
const label = computed(() => statusLabel(props.connection));
const theme = computed(() => STATUS_THEMES[statusClass(props.connection)] || "gray");
const reauth = computed(() => needsReauth(props.connection));

const toolLine = computed(() => {
	const count = props.connection.tool_count;
	if (typeof count !== "number") return "";
	return count === 1 ? __("1 tool") : __("{0} tools", [count]);
});

const connectorTitle = computed(() => {
	const slug = props.connection.connector;
	if (!slug) return "";
	return props.connectors.find((c) => c.slug === slug)?.title || slug;
});

const signInText = computed(() => {
	const { connection } = props;
	if (connection.managed) return __("This site signs itself in.");
	if (reauth.value) return __("The sign-in expired. Sign in again to use this connection.");
	if (connectorTitle.value) return __("Signed in with {0}.", [connectorTitle.value]);
	return __("Added by its address.");
});
</script>

<style scoped>
.detail-side {
	display: flex;
	flex-direction: column;
	gap: var(--ql-space-4);
	min-width: 0;
}

.detail-side__card {
	display: flex;
	flex-direction: column;
	align-items: flex-start;
	gap: var(--ql-space-2);
	padding: var(--ql-space-4);
	border: 1px solid var(--ql-border);
	border-radius: 14px;
	background: var(--ql-surface);
}

.detail-side__title {
	margin: 0;
	font-size: 0.8125rem;
	font-weight: 600;
	color: var(--ql-text);
}

.detail-side__text {
	margin: 0;
	font-size: 0.8125rem;
	line-height: 1.45;
	color: var(--ql-text-secondary);
}

.detail-side__dot {
	width: 6px;
	height: 6px;
	border-radius: 50%;
	background: currentColor;
}

.detail-side__buttons {
	display: flex;
	flex-wrap: wrap;
	gap: var(--ql-space-2);
}
</style>
