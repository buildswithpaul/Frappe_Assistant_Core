<template>
	<div
		class="connection-row"
		:class="{
			'needs-attention': needsAttention,
			'has-fix': showFix,
			'is-managed': connection.managed,
			'is-compact': compact,
		}"
		data-test="connection-card"
		@click="openRow"
	>
		<ConnectorLogo
			class="connection-row__logo"
			:icon="logo"
			:fallback-icon="fallbackIcon"
			:title="connection.server_name"
			:size="compact ? 32 : 40"
		/>

		<div class="connection-row__text">
			<div class="connection-row__identity">
				<h3 class="connection-row__name">
					<!-- The row's click opens the detail page for the mouse; this button is
					     the same action for the keyboard and for assistive tech. -->
					<button type="button" class="connection-row__open" data-test="open">
						{{ connection.server_name }}
					</button>
				</h3>
				<span v-if="connection.managed" class="connection-row__pill" data-test="always-on">
					{{ __("Always on") }}
				</span>
				<Badge :theme="statusTheme" size="sm" class="connection-row__status" :class="badgeClass" data-test="status">
					<template #prefix><span class="connection-row__dot" aria-hidden="true" /></template>
					{{ statusLabel }}
				</Badge>
			</div>

			<!-- A connection that needs the person says why, in place of its details. -->
			<p v-if="needsAttention" class="connection-row__attention" data-test="attention">{{ attentionText }}</p>
			<p v-else class="connection-row__meta">
				<span v-if="!compact" class="connection-row__host" :title="connection.endpoint_url">{{ host }}</span>
				<span v-if="compact && toolCountLabel" data-test="tool-count">{{ toolCountLabel }}</span>
				<span v-if="showCounts && !compact" class="connection-row__counts" data-test="counts">
					<span v-if="!measuredCounts.length">{{ __("not measured yet") }}</span>
					<span v-for="item in measuredCounts" v-else :key="item.key">{{ item.label }}</span>
				</span>
				<span v-if="hiddenLabel">{{ hiddenLabel }}</span>
			</p>
		</div>

		<ConnectionRowActions
			:connection="connection"
			:enabled="isEnabled"
			:hand-entered="isHandEntered"
			:show-fix="showFix"
			:busy="busy"
			@action="(key) => emit(key, connection.server_name)"
		/>
	</div>
</template>

<script setup>
import { computed } from "vue";
import { Badge } from "frappe-ui";
import { __ } from "@/utils/i18n";
import { getSiteLogo } from "@/utils/siteLogo";
import ConnectorLogo from "./catalog/ConnectorLogo.vue";
import ConnectionRowActions from "./ConnectionRowActions.vue";
import { capabilityCounts, hasCountFields } from "./detail/capabilityCounts";
import {
	endpointHost,
	isEnabled as connectionEnabled,
	needsAttention as connectionNeedsAttention,
	needsReauth as connectionNeedsReauth,
	statusClass,
	statusLabel as connectionStatusLabel,
} from "./detail/connectionStatus";

const props = defineProps({
	connection: { type: Object, required: true },
	// The row's app logo and its connector's behind it (connectorGroups.rowLogo); with neither,
	// the letter of the name.
	icon: { type: String, default: null },
	fallbackIcon: { type: String, default: null },
	// Inside a connector group: a smaller logo, no hostname, a tool count, and the group's header
	// holds the sign-in fix.
	compact: { type: Boolean, default: false },
	busy: { type: Boolean, default: false },
});

const emit = defineEmits(["open", "test", "toggle", "remove", "edit", "reconnect"]);

// Selecting the host or a count to copy it ends in a click on the row; that is
// not a request to leave the page.
function openRow() {
	if (window.getSelection?.()?.toString()) return;
	emit("open", props.connection.server_name);
}

// The managed row is this site itself: its logo is the site's own, not a catalog connector's.
const logo = computed(() => (props.connection.managed ? getSiteLogo() : props.icon));

const isEnabled = computed(() => connectionEnabled(props.connection));

// The edit form asks for an endpoint and an authentication type, which are exactly
// what a wizard-built connection must not have re-typed by hand (its auth_type is
// not among the form's options, so one save would strand the stored tokens).
// AR also refuses endpoint and auth edits on a catalog connector's rows.
const isHandEntered = computed(
	() => !props.connection.connector && ["None", "APIKey"].includes(props.connection.auth_type)
);

const needsReauth = computed(() => connectionNeedsReauth(props.connection));
// Inside a connector group the header holds the one fix for the shared sign-in.
const showFix = computed(() => needsReauth.value && !props.compact);

// Only raise the row when the person can act. A managed row that reports an
// expired token recovers on its own; the status badge already says so.
const needsAttention = computed(() => connectionNeedsAttention(props.connection));

const attentionText = computed(() => {
	if (needsReauth.value) {
		return __("This connection's sign-in has expired. Sign in again to restore it.");
	}
	return props.connection.error_message || __("This connection is unreachable.");
});

const host = computed(() => endpointHost(props.connection));

// An older AR sends no count fields at all: say nothing rather than guess.
const showCounts = computed(() => hasCountFields(props.connection));

// A measured zero is noise on a row. "Not measured yet" stands alone when AR has
// measured nothing, and is never rendered as a zero.
const measuredCounts = computed(() =>
	capabilityCounts(props.connection).filter(
		(item) => item.count !== null && (item.count > 0 || item.key === "tools")
	)
);

const toolCountLabel = computed(() => {
	const count = props.connection.tool_count;
	if (count == null) return "";
	return count === 1 ? __("1 tool") : __("{0} tools", [count]);
});

const hiddenLabel = computed(() => {
	const count = (props.connection.blocked_tools || []).length;
	if (!count) return "";
	return count === 1 ? __("1 tool hidden") : __("{0} tools hidden", [count]);
});

const STATUS_THEMES = { "is-active": "green", "is-error": "red", "is-token-expired": "amber" };
const statusLabel = computed(() => connectionStatusLabel(props.connection));
const badgeClass = computed(() => statusClass(props.connection));
const statusTheme = computed(() => STATUS_THEMES[badgeClass.value] || "gray");
</script>

<style scoped>
/* A card of its own on the list; inside a connector group, a row under the group's header. */
.connection-row {
	display: flex;
	align-items: center;
	gap: var(--ql-space-3);
	padding: var(--ql-space-4);
	border: 1px solid var(--ql-border);
	border-radius: 14px;
	background: var(--ql-surface);
	cursor: pointer;
	transition: background-color 0.15s ease;
}

.connection-row.is-compact {
	padding: 12px var(--ql-space-4);
	border: 0;
	border-radius: 0;
	background: transparent;
}

.connection-row.is-compact:hover {
	background: var(--ql-subtle);
}

/* The ERP itself, not a tool anyone chose to add: seated rather than raised. */
.connection-row.is-managed {
	background: var(--ql-subtle);
}

/* The one thing on the page worth raising a voice about: an amber edge. */
.connection-row.needs-attention {
	border-color: color-mix(in srgb, var(--ql-warning) 45%, var(--ql-border));
}

.connection-row.is-compact.needs-attention {
	box-shadow: inset 3px 0 0 var(--ql-warning);
}

.connection-row__text {
	flex: 1;
	min-width: 0;
}

.connection-row__identity {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 4px var(--ql-space-2);
	min-width: 0;
}

.connection-row__name {
	min-width: 0;
	margin: 0;
	font-size: 15px;
	font-weight: 600;
	line-height: 1.35;
	color: var(--ql-text);
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.connection-row.is-compact .connection-row__name {
	font-size: 14px;
	font-weight: 500;
}

.connection-row__open {
	max-width: 100%;
	padding: 0;
	border: none;
	background: none;
	font: inherit;
	color: inherit;
	text-align: left;
	cursor: pointer;
	overflow: hidden;
	text-overflow: ellipsis;
}

.connection-row__open:hover {
	color: var(--ql-accent);
}

.connection-row__open:focus-visible {
	outline: 2px solid var(--ql-accent);
	outline-offset: 2px;
	border-radius: var(--ql-radius-sm);
}

/* Outlined rather than filled: on the seated managed row a filled pill would disappear. */
.connection-row__pill {
	flex-shrink: 0;
	padding: 0 7px;
	border: 1px solid var(--ql-border-hover);
	border-radius: 9999px;
	font-size: 11px;
	font-weight: 500;
	line-height: 1.5rem;
	color: var(--ql-text-secondary);
}

.connection-row__dot {
	width: 6px;
	height: 6px;
	border-radius: 50%;
	background: currentColor;
}

.connection-row__meta,
.connection-row__attention {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 2px var(--ql-space-3);
	margin: 2px 0 0;
	font-size: 12.5px;
	line-height: 1.45;
	color: var(--ql-text-secondary);
	min-width: 0;
}

.connection-row__host {
	min-width: 0;
	font-family: var(--ql-font-mono);
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.connection-row__counts {
	display: inline-flex;
	flex-wrap: wrap;
	gap: var(--ql-space-3);
}

/* On a phone a row's fix takes a line of its own under the text, so the text keeps its width. */
@media (max-width: 640px) {
	.connection-row.has-fix {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		row-gap: 10px;
	}

	.connection-row.has-fix .row-actions {
		grid-column: 2;
	}
}

@media (prefers-reduced-motion: reduce) {
	.connection-row {
		transition: none;
	}
}
</style>
