<template>
	<div
		class="connection-row"
		:class="{ 'needs-attention': needsAttention, 'is-managed': connection.managed, 'is-bare': !showLogo, 'is-compact': compact }"
		data-test="connection-card"
		@click="openRow"
	>
		<div class="connection-row__body">
			<ConnectorLogo
				v-if="showLogo"
				class="connection-row__logo"
				:icon="icon"
				:title="connection.server_name"
				:size="36"
			/>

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
			</div>

			<p class="connection-row__meta">
				<span v-if="!compact" class="connection-row__host" :title="connection.endpoint_url">{{
					host
				}}</span>
				<span class="connection-row__status" :class="badgeClass" data-test="status">
					<span class="connection-row__dot" aria-hidden="true"></span>{{ statusLabel }}
				</span>
				<span v-if="compact && toolCountLabel" data-test="tool-count">{{ toolCountLabel }}</span>
				<span v-if="hiddenCount">{{ __("{0} hidden", [countLabel(hiddenCount, "tool", "tools")]) }}</span>
			</p>

			<p v-if="showCounts && !compact" class="connection-row__counts" data-test="counts">
				<span v-if="!measuredCounts.length">{{ __("not measured yet") }}</span>
				<span v-for="item in measuredCounts" v-else :key="item.key">{{ item.label }}</span>
			</p>

			<!-- Clicks here must not open the detail view. Test comes last so it forms one
			     aligned column down the ledger; Remove is not a peer of Test. -->
			<RowMenu
				v-if="compact"
				class="connection-row__menu"
				:items="menuItems"
				:label="__('Actions for {0}', [connection.server_name])"
				:disabled="busy"
				@select="onMenuSelect"
			/>
			<div v-else class="connection-row__actions" @click.stop>
				<template v-if="!connection.managed">
					<button
						type="button"
						class="connection-row__link"
						data-test="toggle"
						:disabled="busy"
						@click="$emit('toggle', connection.server_name)"
					>
						{{ isEnabled ? __("Disable") : __("Enable") }}
					</button>
					<!-- Only the hand-entered kinds have anything left to edit: a wizard-built
					     connection discovered its own authentication and owns its tokens. -->
					<button
						v-if="isHandEntered"
						type="button"
						class="connection-row__link"
						data-test="edit"
						:disabled="busy"
						@click="$emit('edit', connection.server_name)"
					>
						{{ __("Edit") }}
					</button>
					<button
						type="button"
						class="connection-row__link connection-row__link--danger"
						data-test="remove"
						:disabled="busy"
						@click="$emit('remove', connection.server_name)"
					>
						{{ __("Remove") }}
					</button>
					<span class="connection-row__divider" aria-hidden="true"></span>
				</template>

				<button
					type="button"
					class="connection-row__action"
					data-test="test"
					:disabled="busy"
					@click="$emit('test', connection.server_name)"
				>
					{{ __("Test") }}
				</button>
			</div>
		</div>

		<!-- A connection that needs the user is the one thing on this page worth raising
		     your voice about. Everything healthy stays quiet. -->
		<div v-if="needsAttention" class="connection-row__attention" @click.stop>
			<p class="connection-row__attention-text">{{ attentionText }}</p>
			<button
				v-if="needsReauth"
				type="button"
				class="connection-row__reconnect"
				data-test="reconnect"
				:disabled="busy"
				@click="$emit('reconnect', connection.server_name)"
			>
				{{ __("Reconnect") }}
			</button>
		</div>
	</div>
</template>

<script setup>
import { computed } from "vue";
import { __ } from "@/utils/i18n";
import ConnectorLogo from "./catalog/ConnectorLogo.vue";
import RowMenu from "./RowMenu.vue";
import { capabilityCounts, countLabel, hasCountFields } from "./detail/capabilityCounts";
import {
	endpointHost,
	isEnabled as connectionEnabled,
	needsReauth as connectionNeedsReauth,
	statusClass,
	statusLabel as connectionStatusLabel,
} from "./detail/connectionStatus";

const props = defineProps({
	connection: { type: Object, required: true },
	// The logo of the catalog connector this row came from; null gives the letter avatar.
	icon: { type: String, default: null },
	// Rows inside a connector group sit under that connector's own logo.
	showLogo: { type: Boolean, default: true },
	// Inside a group: no hostname, a tool count, and the actions fold into a menu.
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

const isEnabled = computed(() => connectionEnabled(props.connection));

// The edit form asks for an endpoint and an authentication type, which are exactly
// what a wizard-built connection must not have re-typed by hand (its auth_type is
// not among the form's options, so one save would strand the stored tokens).
// AR also refuses endpoint and auth edits on a catalog connector's rows.
const isHandEntered = computed(
	() => !props.connection.connector && ["None", "APIKey"].includes(props.connection.auth_type)
);

const needsReauth = computed(() => connectionNeedsReauth(props.connection));

// Only raise the strip when the user can act. A managed row that reports an
// expired token recovers on its own; the status chip already says so.
const needsAttention = computed(() => needsReauth.value || props.connection.status === "Error");

const attentionText = computed(() => {
	if (needsReauth.value) {
		return __("This connection's access has expired. Reconnect to restore it.");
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
	const tools = capabilityCounts(props.connection).find((item) => item.key === "tools");
	return tools?.count == null ? "" : countLabel(tools.count, "tool", "tools");
});

// Same actions as the standalone row's buttons, in the same order; each key is
// the event the button emits, so a menu pick cannot diverge from a click.
const menuItems = computed(() => {
	if (props.connection.managed) return [{ key: "test", label: __("Test") }];
	return [
		{ key: "toggle", label: isEnabled.value ? __("Disable") : __("Enable") },
		...(isHandEntered.value ? [{ key: "edit", label: __("Edit") }] : []),
		{ key: "remove", label: __("Remove"), danger: true },
		{ key: "test", label: __("Test") },
	];
});

function onMenuSelect(key) {
	emit(key, props.connection.server_name);
}

const hiddenCount = computed(() => (props.connection.blocked_tools || []).length);
const statusLabel = computed(() => connectionStatusLabel(props.connection));
const badgeClass = computed(() => statusClass(props.connection));
</script>

<style scoped>
.connection-row {
	background: var(--ql-surface);
}

/* The ERP itself, not a tool anyone chose to add — seated rather than raised so
   it reads as part of the furniture. */
.connection-row.is-managed {
	background: var(--ql-subtle);
}

.connection-row__body {
	display: grid;
	grid-template-columns: auto minmax(0, 1fr) auto;
	grid-template-areas:
		"logo identity actions"
		"logo meta     actions"
		"logo counts   actions";
	align-items: center;
	gap: 3px var(--ql-space-6);
	padding: var(--ql-space-4) var(--ql-space-6);
	min-height: 68px;
}

.connection-row.is-bare .connection-row__body {
	grid-template-columns: minmax(0, 1fr) auto;
	grid-template-areas:
		"identity actions"
		"meta     actions"
		"counts   actions";
}

.connection-row__logo {
	grid-area: logo;
	align-self: center;
}

.connection-row__identity {
	grid-area: identity;
	display: flex;
	align-items: center;
	gap: var(--ql-space-2);
	min-width: 0;
}

.connection-row__name {
	margin: 0;
	font-size: 0.9375rem;
	font-weight: 600;
	letter-spacing: -0.005em;
	color: var(--ql-text);
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

/* Outlined rather than filled: this pill sits on the seated managed row, whose
   background is already --ql-subtle, so a filled one would disappear. */
.connection-row__pill {
	flex-shrink: 0;
	padding: 0 7px;
	border: 1px solid var(--ql-border-hover);
	border-radius: 9999px;
	font-size: 0.6875rem;
	font-weight: 500;
	line-height: 1.5rem;
	color: var(--ql-text-muted);
}

.connection-row__meta {
	grid-area: meta;
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: var(--ql-space-2);
	margin: 0;
	font-size: 0.75rem;
	color: var(--ql-text-muted);
	min-width: 0;
}

.connection-row__host {
	font-family: var(--ql-font-mono);
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.connection-row__counts {
	grid-area: counts;
	display: flex;
	flex-wrap: wrap;
	gap: var(--ql-space-3);
	margin: 0;
	font-size: 0.75rem;
	color: var(--ql-text-muted);
}

.connection-row__open {
	max-width: 100%;
	min-width: 0;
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

.connection-row__open:focus-visible {
	outline: 2px solid var(--ql-accent);
	outline-offset: 2px;
	border-radius: var(--ql-radius-sm);
}

.connection-row__open:hover {
	color: var(--ql-accent);
}

.connection-row {
	cursor: pointer;
}

.connection-row__status {
	display: inline-flex;
	align-items: center;
	gap: 5px;
	padding: 0 8px;
	border: 1px solid currentColor;
	border-radius: 9999px;
	font-weight: 500;
	line-height: 1.25rem;
}

.connection-row__dot {
	width: 6px;
	height: 6px;
	border-radius: 50%;
	background: currentColor;
}

.connection-row__status.is-active {
	color: var(--ql-success);
}

.connection-row__status.is-error {
	color: var(--ql-danger);
}

.connection-row__status.is-token-expired {
	color: var(--ql-warning);
}

.connection-row__status.is-neutral {
	color: var(--ql-text-muted);
}

.connection-row__actions {
	grid-area: actions;
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: var(--ql-space-2);
	justify-content: flex-end;
}

.connection-row__action {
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

.connection-row__action:hover:not(:disabled) {
	border-color: var(--ql-border-hover);
	color: var(--ql-text);
}

.connection-row__divider {
	width: 1px;
	height: 18px;
	margin: 0 var(--ql-space-1);
	background: var(--ql-border);
}

.connection-row__link {
	padding: 5px 2px;
	border: none;
	background: none;
	font: inherit;
	font-size: 0.75rem;
	color: var(--ql-text-muted);
	cursor: pointer;
	transition: color 0.12s ease;
}

.connection-row__link:hover:not(:disabled) {
	color: var(--ql-text);
}

.connection-row__link--danger:hover:not(:disabled) {
	color: var(--ql-danger);
}

.connection-row__action:disabled,
.connection-row__link:disabled {
	opacity: 0.45;
	cursor: default;
}

.connection-row__attention {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: var(--ql-space-3);
	padding: var(--ql-space-3) var(--ql-space-6);
	background: color-mix(in srgb, var(--ql-warning) 8%, var(--ql-surface));
	border-top: 1px solid color-mix(in srgb, var(--ql-warning) 22%, transparent);
}

.connection-row.needs-attention .connection-row__body {
	padding-bottom: var(--ql-space-3);
}

.connection-row__attention-text {
	margin: 0;
	font-size: 0.8125rem;
	color: var(--ql-text-secondary);
}

.connection-row__reconnect {
	margin-left: auto;
	padding: 5px 12px;
	border: 1px solid var(--ql-warning);
	border-radius: var(--ql-radius-sm);
	background: none;
	font: inherit;
	font-size: 0.8125rem;
	color: var(--ql-warning);
	cursor: pointer;
}

.connection-row__reconnect:hover:not(:disabled) {
	background: color-mix(in srgb, var(--ql-warning) 12%, transparent);
}

.connection-row__menu {
	grid-area: actions;
}

.connection-row.is-compact .connection-row__body {
	min-height: 52px;
	padding-block: var(--ql-space-3);
}

@media (prefers-reduced-motion: reduce) {
	.connection-row__action,
	.connection-row__link {
		transition: none;
	}
}

@media (max-width: 640px) {
	.connection-row.is-bare .connection-row__body {
		grid-template-columns: minmax(0, 1fr);
		grid-template-areas:
			"identity"
			"meta"
			"counts"
			"actions";
	}

	.connection-row__body {
		grid-template-columns: auto minmax(0, 1fr);
		grid-template-areas:
			"logo identity"
			"logo meta"
			"counts counts"
			"actions actions";
		gap: var(--ql-space-2);
	}

	.connection-row__actions {
		justify-content: flex-start;
	}
}
</style>
