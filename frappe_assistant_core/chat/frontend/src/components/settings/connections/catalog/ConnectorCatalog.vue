<template>
	<div class="connector-catalog">
		<!-- An AR without the catalog, or with nothing Available, shows no section at all. -->
		<section v-if="connectors.length" class="connector-catalog__section" data-test="catalog">
			<h3 class="connector-catalog__title">{{ __("Connect the tools you use") }}</h3>

			<div v-if="searchable" class="connector-catalog__filters">
				<input
					v-model="query"
					type="search"
					class="connector-catalog__search"
					data-test="catalog-search"
					:placeholder="__('Search connectors')"
					:aria-label="__('Search connectors')"
				/>
				<div class="connector-catalog__chips" role="group" data-test="catalog-chips">
					<button
						v-for="chip in chips"
						:key="chip.value"
						type="button"
						class="connector-catalog__chip"
						:class="{ 'is-active': category === chip.value }"
						:aria-pressed="category === chip.value"
						@click="category = chip.value"
					>
						{{ chip.label }}
					</button>
				</div>
			</div>

			<div class="connector-catalog__grid">
				<ConnectorCard
					v-for="connector in visible"
					:key="connector.slug"
					:connector="connector"
					@open="openSheet"
				/>
			</div>
			<p v-if="!visible.length" class="connector-catalog__empty">
				{{ __("No connectors match.") }}
			</p>
		</section>

		<ConnectorSheet
			v-if="active"
			:key="active.handle || active.connector.slug"
			:connector="active.connector"
			:handle="active.handle"
			@added="onAdded"
			@close="active = null"
		/>
	</div>
</template>

<script setup>
import { computed, ref, watch } from "vue";
import { api } from "@/api/client";
import { __ } from "@/utils/i18n";
import { logger } from "@/utils/logger";
import { useConnectionsStore } from "@/stores/connectionsStore";
import ConnectorCard from "./ConnectorCard.vue";
import ConnectorSheet from "./ConnectorSheet.vue";
import { SEARCH_THRESHOLD, categoriesOf, filterConnectors } from "./connectorState";

const props = defineProps({
	// A ?connect= deep link whose session belongs to a connector: the sheet
	// reopens at review for it.
	resumeHandle: { type: String, default: "" },
	resumeConnector: { type: String, default: "" },
});

const emit = defineEmits(["added"]);

const store = useConnectionsStore();
const connectors = ref([]);
const query = ref("");
const category = ref("");
const active = ref(null);
let inflight = null;

const searchable = computed(() => connectors.value.length > SEARCH_THRESHOLD);
const chips = computed(() => [
	{ value: "", label: __("All") },
	...categoriesOf(connectors.value).map((value) => ({ value, label: value })),
]);
const visible = computed(() =>
	searchable.value
		? filterConnectors(connectors.value, { query: query.value, category: category.value })
		: connectors.value
);

function loadConnectors() {
	if (inflight) return inflight;
	inflight = api.connections
		.listConnectors()
		.then((payload) => {
			connectors.value = payload?.supported ? payload.connectors || [] : [];
		})
		.catch((err) => {
			// The catalog is an extra: a failure hides it and leaves the page usable.
			logger.error("Failed to load connectors", err);
		})
		.finally(() => {
			inflight = null;
		});
	return inflight;
}

function openSheet(connector) {
	active.value = { connector, handle: "" };
}

async function onAdded(serverNames) {
	active.value = null;
	// The force-load changes the connection names, and that watcher re-reads the catalog.
	await store.load({ force: true });
	emit("added", serverNames);
}

// A connection removed or added elsewhere on the page changes which apps are
// connected, so the cards re-read their state.
const connectionNames = computed(() =>
	store.loaded ? store.connections.map((c) => c.server_name).join("\n") : null
);
watch(connectionNames, (next, previous) => {
	if (previous !== null && next !== previous) loadConnectors();
});

const firstLoad = loadConnectors();

watch(
	() => props.resumeHandle,
	async (handle) => {
		if (!handle) return;
		await firstLoad;
		const slug = props.resumeConnector;
		const connector = connectors.value.find((c) => c.slug === slug) || { slug, title: slug, apps: [] };
		active.value = { connector, handle };
	},
	{ immediate: true }
);
</script>

<style scoped>
/* The wrapper adds no box of its own, so a hidden catalog leaves no gap. */
.connector-catalog {
	display: contents;
}

.connector-catalog__section {
	display: flex;
	flex-direction: column;
	gap: var(--ql-space-3);
}

.connector-catalog__title {
	margin: 0;
	font-size: 0.9375rem;
	font-weight: 600;
	color: var(--ql-text);
}

.connector-catalog__filters {
	display: flex;
	flex-direction: column;
	gap: var(--ql-space-2);
}

.connector-catalog__search {
	max-width: 20rem;
	padding: 6px 10px;
	border: 1px solid var(--ql-border);
	border-radius: var(--ql-radius-sm);
	background: var(--ql-surface);
	font: inherit;
	font-size: 0.8125rem;
	color: var(--ql-text);
}

.connector-catalog__chips {
	display: flex;
	flex-wrap: wrap;
	gap: 6px;
}

.connector-catalog__chip {
	padding: 3px 10px;
	border: 1px solid var(--ql-border);
	border-radius: 999px;
	background: var(--ql-surface);
	font: inherit;
	font-size: 0.75rem;
	color: var(--ql-text-secondary);
	cursor: pointer;
}

.connector-catalog__chip.is-active {
	border-color: var(--ql-accent);
	color: var(--ql-accent);
}

.connector-catalog__grid {
	display: grid;
	grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr));
	gap: var(--ql-space-3);
}

.connector-catalog__empty {
	margin: 0;
	font-size: 0.8125rem;
	color: var(--ql-text-muted);
}
</style>
