<template>
	<header class="connections-header" data-test="connections-header">
		<div class="connections-header__top">
			<div class="connections-header__text">
				<h1 class="connections-header__title">{{ __("Connections") }}</h1>
				<p class="connections-header__lead">
					{{ __("The apps FAC can work in for you. It asks before it sends, changes or deletes anything.") }}
				</p>
			</div>
			<Button variant="outline" icon-left="lucide-link" data-test="connect-url" @click="emit('connect-url')">
				{{ __("Connect by URL") }}
			</Button>
		</div>

		<!-- Only a catalog AR has confirmed gives the page a directory, so only then two views. -->
		<div v-if="browseAvailable" class="connections-header__toolbar">
			<TabButtons
				:model-value="view"
				:options="tabs"
				:aria-label="__('Connections view')"
				data-test="view-switch"
				@update:model-value="emit('update:view', $event)"
			>
				<template #suffix="{ button }">
					<span
						v-if="button.value === 'connected' && connectedCount !== null"
						class="connections-header__count"
						data-test="connected-count"
					>
						{{ connectedCount }}
					</span>
				</template>
			</TabButtons>
			<div v-if="view === 'browse'" class="connections-header__search">
				<TextInput
					ref="searchInput"
					type="search"
					:model-value="query"
					:placeholder="__('Search apps')"
					:aria-label="__('Search apps')"
					aria-keyshortcuts="/"
					data-test="search"
					@update:model-value="emit('update:query', $event)"
				>
					<template #prefix>
						<span class="lucide-search connections-header__search-icon" aria-hidden="true" />
					</template>
					<template #suffix>
						<button
							v-if="query"
							type="button"
							class="connections-header__clear"
							:aria-label="__('Clear search')"
							data-test="clear-search"
							@click="clearSearch"
						>
							<span class="lucide-x" aria-hidden="true" />
						</button>
						<kbd v-else class="connections-header__kbd" aria-hidden="true">/</kbd>
					</template>
				</TextInput>
			</div>
		</div>
	</header>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { Button, TabButtons, TextInput } from "frappe-ui";
import { __ } from "@/utils/i18n";

// The page's title, the way in by URL, the Connected/Browse switch and the directory's search.
const props = defineProps({
	// "connected" | "browse" (useConnectionsView).
	view: { type: String, required: true },
	// null until the list has loaded: a count of 0 there would be a false claim.
	connectedCount: { type: Number, default: null },
	browseAvailable: { type: Boolean, default: false },
	query: { type: String, default: "" },
});

const emit = defineEmits(["update:view", "update:query", "connect-url"]);

const tabs = computed(() => [
	{ label: __("Connected"), value: "connected" },
	{ label: __("Browse apps"), value: "browse" },
]);

const searchInput = ref(null);

// Where a typed "/" is text, not a shortcut.
const TYPING = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';

// "/" jumps to the search, as on most directories: only on Browse (the only view that renders
// it), never while the person is typing, and never past an open panel or dialog (its focus trap
// would only pull focus back).
function focusSearch(event) {
	if (event.key !== "/" || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
	if (!searchInput.value) return;
	if (event.target instanceof Element && event.target.closest(TYPING)) return;
	if (document.querySelector('[aria-modal="true"]')) return;
	event.preventDefault();
	searchInput.value.focus();
}

// The browser's own clear button is hidden (see the styles): it ignores the theme.
function clearSearch() {
	emit("update:query", "");
	searchInput.value?.focus();
}

onMounted(() => document.addEventListener("keydown", focusSearch));
onBeforeUnmount(() => document.removeEventListener("keydown", focusSearch));
</script>

<style scoped>
.connections-header {
	display: flex;
	flex-direction: column;
	gap: 22px;
}

.connections-header__top {
	display: flex;
	align-items: flex-end;
	gap: var(--ql-space-4);
}

.connections-header__text {
	flex: 1;
	min-width: 0;
}

.connections-header__title {
	margin: 0;
	font-family: var(--ql-font-display, Georgia, "Source Serif 4", serif);
	font-size: 28px;
	font-weight: 600;
	line-height: 1.15;
	letter-spacing: -0.01em;
	color: var(--ql-text);
}

.connections-header__lead {
	margin: 4px 0 0;
	font-size: 14px;
	line-height: 1.45;
	color: var(--ql-text-secondary);
}

.connections-header__toolbar {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: var(--ql-space-3);
}

.connections-header__count {
	font-size: 12px;
	font-weight: 500;
	color: var(--ql-text-secondary);
}

.connections-header__search {
	flex: 1;
	min-width: 200px;
	max-width: 420px;
}

.connections-header__search-icon {
	font-size: 16px;
	color: var(--ql-text-secondary);
}

.connections-header__search :deep(input[type="search"]::-webkit-search-cancel-button) {
	-webkit-appearance: none;
	appearance: none;
}

.connections-header__clear {
	display: inline-flex;
	padding: 2px;
	border: 0;
	border-radius: var(--ql-radius-sm);
	background: none;
	font-size: 14px;
	color: var(--ql-text-secondary);
	cursor: pointer;
}

.connections-header__clear:hover {
	color: var(--ql-text);
}

.connections-header__clear:focus-visible {
	outline: 2px solid var(--ql-accent);
	outline-offset: 1px;
}

.connections-header__kbd {
	padding: 2px 5px;
	border: 1px solid var(--ql-border-hover);
	border-radius: 5px;
	font: 500 11px/1 var(--ql-font-ui, inherit);
	color: var(--ql-text-secondary);
}

/* On a phone the explanation keeps the full width and Connect by URL drops below it. */
@media (max-width: 640px) {
	.connections-header__top {
		flex-wrap: wrap;
		align-items: flex-start;
	}

	.connections-header__text {
		flex-basis: 100%;
	}

	.connections-header__title {
		font-size: 24px;
	}

	.connections-header__search {
		flex-basis: 100%;
		max-width: none;
	}
}
</style>
