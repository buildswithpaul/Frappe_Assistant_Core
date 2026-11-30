<template>
	<div class="connector-catalog">
		<section class="connector-catalog__section" data-test="catalog">
			<div class="connector-catalog__filters">
				<input
					v-model="query"
					type="search"
					class="connector-catalog__search"
					data-test="catalog-search"
					:placeholder="__('Search apps')"
					:aria-label="__('Search apps')"
				/>
				<div v-if="showChips" class="connector-catalog__chips" role="group" :aria-label="__('Categories')" data-test="catalog-chips">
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

			<p v-if="connectors.length && !visible.length" class="connector-catalog__empty">
				{{ __("No apps match.") }}
			</p>

			<!-- The Custom URL tile stays last, filter or not: it is the way in for anything unlisted. -->
			<div ref="gridRef" class="connector-catalog__grid" data-test="catalog-grid">
				<ConnectorTile
					v-for="connector in visible"
					:key="connector.slug"
					:connector="connector"
					@open="openDrawer"
				/>
				<CustomUrlTile @open="$emit('custom')" />
			</div>
		</section>

		<ConnectorDrawer
			v-if="active"
			:key="active.handle || active.connector.slug"
			:connector="active.connector"
			:handle="active.handle"
			@added="onAdded"
			@close="closeDrawer"
		/>
	</div>
</template>

<script setup>
import { computed, nextTick, ref, watch } from "vue";
import { __ } from "@/utils/i18n";
import { useConnectionsStore } from "@/stores/connectionsStore";
import ConnectorDrawer from "./ConnectorDrawer.vue";
import ConnectorTile from "./ConnectorTile.vue";
import CustomUrlTile from "./CustomUrlTile.vue";
import { CHIPS_THRESHOLD, categoriesOf, filterConnectors } from "./connectorState";

const props = defineProps({
	// A ?connect= deep link whose session belongs to a connector: the drawer
	// reopens at review for it.
	resumeHandle: { type: String, default: "" },
	resumeConnector: { type: String, default: "" },
});

// "custom": the Custom URL tile, which the page answers with the add wizard.
const emit = defineEmits(["added", "custom"]);

const store = useConnectionsStore();
const connectors = computed(() => store.connectors);
const query = ref("");
const category = ref("");
const active = ref(null);
const gridRef = ref(null);

const showChips = computed(() => connectors.value.length > CHIPS_THRESHOLD);
const chips = computed(() => [
	{ value: "", label: __("All") },
	...categoriesOf(connectors.value).map((value) => ({ value, label: value })),
]);
const visible = computed(() =>
	filterConnectors(connectors.value, {
		query: query.value,
		category: showChips.value ? category.value : "",
	})
);

function openDrawer(connector) {
	active.value = { connector, handle: "" };
}

// Focus goes back to the connector's tile, read from the grid rather than
// document.activeElement: Safari does not focus a clicked button, and a
// resumed sign-in opened the drawer without any click.
async function closeDrawer() {
	const slug = active.value?.connector.slug;
	active.value = null;
	await nextTick();
	const tiles = gridRef.value?.querySelectorAll('[data-test="connector-tile"]') || [];
	[...tiles].find((tile) => tile.dataset.slug === slug)?.focus();
}

async function onAdded(serverNames) {
	closeDrawer();
	// The force-load changes the connection names, and that watcher re-reads the catalog.
	await store.load({ force: true });
	emit("added", serverNames);
}

// A connection removed or added elsewhere on the page changes which apps are
// connected, so the tiles re-read their state.
const connectionNames = computed(() =>
	store.loaded ? store.connections.map((c) => c.server_name).join("\n") : null
);
watch(connectionNames, (next, previous) => {
	if (previous !== null && next !== previous) store.loadConnectors();
});

const firstLoad = store.loadConnectors();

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
.connector-catalog__section {
	display: flex;
	flex-direction: column;
	gap: var(--ql-space-3);
}

.connector-catalog__filters {
	display: flex;
	flex-direction: column;
	gap: var(--ql-space-2);
}

.connector-catalog__search {
	width: 100%;
	max-width: 24rem;
	box-sizing: border-box;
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
	grid-template-columns: minmax(0, 1fr);
	gap: var(--ql-space-3);
}

@media (min-width: 640px) {
	.connector-catalog__grid {
		grid-template-columns: repeat(2, minmax(0, 1fr));
	}
}

@media (min-width: 1024px) {
	.connector-catalog__grid {
		grid-template-columns: repeat(3, minmax(0, 1fr));
	}
}

.connector-catalog__empty {
	margin: 0;
	font-size: 0.8125rem;
	color: var(--ql-text-muted);
}
</style>
