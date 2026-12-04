<template>
	<section class="connected-list" data-test="your-connections">
		<p v-if="loadError" class="connected-list__notice">
			{{ __("Couldn't load your connections.") }}
			<button type="button" class="connected-list__retry" :disabled="retrying" @click="emit('retry')">
				{{ retrying ? __("Loading…") : __("Try again") }}
			</button>
		</p>

		<p v-else-if="loading" class="connected-list__notice">{{ __("Loading…") }}</p>
		<p v-else-if="arUnreachable" class="connected-list__notice">
			{{ __("We couldn't reach your assistant runtime, so your connections are unavailable right now.") }}
		</p>

		<div v-else-if="!entries.length" class="connected-list__blank" data-test="connected-empty">
			<h3 class="connected-list__blank-title">{{ __("Nothing connected yet") }}</h3>
			<Button v-if="browseAvailable" variant="solid" data-test="empty-browse" @click="emit('browse')">
				{{ __("Browse apps") }}
			</Button>
			<!-- Without a directory, a pasted address is the only way in. -->
			<p v-else class="connected-list__blank-text">
				{{
					__(
						"Give the assistant a tool to work with — paste an MCP endpoint and it checks the address, handles the sign-in, and shows you what the tool can do before anything is saved."
					)
				}}
			</p>
		</div>

		<template v-for="entry in entries" v-else :key="entry.key">
			<ConnectorGroup
				v-if="entry.kind === 'group'"
				:slug="entry.slug"
				:title="entry.title"
				:icon="entry.icon"
				:rows="entry.rows"
				:busy="entry.rows.some((row) => isBusy(row.server_name))"
				:can-add="addableSlugs.has(entry.slug)"
				@add="emit('add', entry.slug)"
				@reconnect="(name) => emit('reconnect', name)"
				@remove="(names) => emit('remove-group', entry.title, names)"
			>
				<ConnectionCard
					v-for="connection in entry.rows"
					:key="connection.server_name"
					v-bind="cardBindings(connection)"
					compact
					v-on="cardHandlers"
				/>
			</ConnectorGroup>
			<ConnectionCard v-else v-bind="cardBindings(entry.row)" v-on="cardHandlers" />
		</template>
	</section>
</template>

<script setup>
import { computed } from "vue";
import { Button } from "frappe-ui";
import { __ } from "@/utils/i18n";
import ConnectionCard from "./ConnectionCard.vue";
import ConnectorGroup from "./ConnectorGroup.vue";
import { hasAppsToAdd } from "./catalog/connectorState";
import { rowLogo } from "./connectorGroups";

// The Connected tab's main column: the list's load states, then a card per connection, a
// connector's apps sharing one card under its header.
const props = defineProps({
	// groupConnections() over the list and the catalog.
	entries: { type: Array, required: true },
	// The catalog's connectors: each row's app logo, and which groups have apps left to add.
	connectors: { type: Array, default: () => [] },
	loading: { type: Boolean, default: false },
	loadError: { type: Boolean, default: false },
	retrying: { type: Boolean, default: false },
	arUnreachable: { type: Boolean, default: false },
	browseAvailable: { type: Boolean, default: false },
	isBusy: { type: Function, required: true },
});

// The row events carry the server name; "add" the connector's slug; "remove-group" its title and
// every server name.
const emit = defineEmits([
	"open",
	"test",
	"toggle",
	"remove",
	"edit",
	"reconnect",
	"add",
	"remove-group",
	"browse",
	"retry",
]);

const addableSlugs = computed(() => new Set(props.connectors.filter(hasAppsToAdd).map((c) => c.slug)));

const cardHandlers = Object.fromEntries(
	["open", "test", "toggle", "remove", "edit", "reconnect"].map((name) => [name, (server) => emit(name, server)])
);

function cardBindings(connection) {
	const { icon, fallbackIcon } = rowLogo(connection, props.connectors);
	return { connection, icon, fallbackIcon, busy: props.isBusy(connection.server_name) };
}
</script>

<style scoped>
.connected-list {
	display: flex;
	flex-direction: column;
	gap: 14px;
	min-width: 0;
}

.connected-list__notice {
	margin: 0;
	font-size: 14px;
	color: var(--ql-text-secondary);
}

.connected-list__retry {
	margin-left: 6px;
	padding: 0;
	border: none;
	background: none;
	font: inherit;
	color: var(--ql-accent);
	cursor: pointer;
	text-decoration: underline;
}

.connected-list__blank {
	display: flex;
	flex-direction: column;
	align-items: center;
	gap: var(--ql-space-4);
	padding: var(--ql-space-12) var(--ql-space-6);
	border: 1px solid var(--ql-border);
	border-radius: 14px;
	background: var(--ql-surface);
	text-align: center;
}

.connected-list__blank-title {
	margin: 0;
	font-family: var(--ql-font-display, Georgia, "Source Serif 4", serif);
	font-size: 17px;
	color: var(--ql-text);
}

.connected-list__blank-text {
	max-width: 46ch;
	margin: 0;
	font-size: 13px;
	line-height: 1.6;
	color: var(--ql-text-secondary);
}
</style>
