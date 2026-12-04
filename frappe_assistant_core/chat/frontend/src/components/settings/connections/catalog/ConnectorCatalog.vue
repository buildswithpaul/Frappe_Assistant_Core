<template>
	<!-- Inside the page's frappe-ui scope (ConnectionsSettings' root). -->
	<div class="app-directory" data-test="catalog">
		<CategoryChips
			v-if="showChips"
			:model-value="activeCategory"
			:categories="categories"
			:panel-id="panelId"
			@update:model-value="category = $event"
		/>

		<div
			:id="panelId"
			class="app-directory__sections"
			:role="showChips ? 'tabpanel' : undefined"
			:aria-labelledby="showChips ? chipTabId(panelId, activeCategory) : undefined"
		>
			<p class="app-directory__empty" role="status" data-test="no-match">{{ emptyMessage }}</p>

			<!-- The Connect by URL card ends the last grid, filter or not: it is the way in for
			     anything the directory doesn't list. -->
			<DirectorySection
				v-for="(section, index) in sections"
				:key="section.id"
				:section="section"
				@open="emit('open-app', $event)"
			>
				<template v-if="index === sections.length - 1" #after>
					<CustomUrlTile @open="emit('custom')" />
				</template>
			</DirectorySection>
			<div v-if="!sections.length" class="app-directory__alone">
				<CustomUrlTile @open="emit('custom')" />
			</div>
		</div>
	</div>
</template>

<script setup>
import { computed, ref, useId, watch } from "vue";
import { useConnectionsStore } from "@/stores/connectionsStore";
import { __ } from "@/utils/i18n";
import CategoryChips, { chipTabId } from "./CategoryChips.vue";
import CustomUrlTile from "./CustomUrlTile.vue";
import DirectorySection from "./DirectorySection.vue";
import { directoryCategories, directorySections, toAppEntries } from "./appDirectory";

// Browse apps: one card per catalog app, Featured first, then a section per category. The page
// owns the search box (the query) and the add panel; this only lays the apps out and says which
// one the user chose.
const props = defineProps({
	query: { type: String, default: "" },
});

// "open-app": a card, with its AppEntry. "custom": the Connect by URL card.
const emit = defineEmits(["open-app", "custom"]);

const store = useConnectionsStore();
const category = ref("");
const panelId = useId();

const entries = computed(() => toAppEntries(store.connectors, store.connections));
const categories = computed(() => directoryCategories(entries.value));
// The page always passes a string; a stray null must not take the directory down.
const queryText = computed(() => String(props.query || "").trim());
const searching = computed(() => Boolean(queryText.value));

// Search spans every category, so the chips step aside while a query is typed.
const showChips = computed(() => !searching.value && categories.value.length > 1);
// A chosen category the catalog no longer lists reads as All, so the page never goes blank.
const activeCategory = computed(() =>
	showChips.value && categories.value.includes(category.value) ? category.value : ""
);

const sections = computed(() =>
	directorySections(entries.value, { category: activeCategory.value, query: queryText.value }).filter(
		(section) => section.apps.length
	)
);

const emptyMessage = computed(() =>
	searching.value && !sections.value.length ? __("No apps match “{0}”.", [queryText.value]) : ""
);

// A connection removed or added elsewhere on the page changes which apps are connected, so the
// catalog's app states are read again.
const connectionNames = computed(() =>
	store.loaded ? store.connections.map((c) => c.server_name).join("\n") : null
);
watch(connectionNames, (next, previous) => {
	if (previous !== null && next !== previous) store.loadConnectors();
});

store.loadConnectors();
</script>

<style scoped>
.app-directory {
	display: flex;
	flex-direction: column;
	gap: 24px;
	min-width: 0;
}

.app-directory__sections {
	display: flex;
	flex-direction: column;
	gap: 34px;
	min-width: 0;
}

.app-directory__empty {
	margin: 0;
	font-size: 14px;
	color: var(--ql-text-secondary);
}

/* Empty, the status line leaves the layout (no gap) but stays in the accessibility tree, so a
   search that finds nothing is still announced when its text arrives. */
.app-directory__empty:empty {
	position: absolute;
}

.app-directory__alone {
	display: grid;
	grid-template-columns: repeat(auto-fill, minmax(min(248px, 100%), 1fr));
}

@media (max-width: 640px) {
	.app-directory {
		gap: 16px;
	}

	.app-directory__sections {
		gap: 24px;
	}
}
</style>
