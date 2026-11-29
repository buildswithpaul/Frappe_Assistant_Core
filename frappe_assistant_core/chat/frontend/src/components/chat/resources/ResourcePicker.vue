<template>
	<div
		ref="rootRef"
		class="resource-picker"
		role="dialog"
		:aria-label="__('Attach from {0}', [server])"
		@keydown="onKeydown"
	>
		<div class="picker-header">
			<span class="picker-title">{{ __("Attach from {0}", [server]) }}</span>
			<button type="button" class="picker-close" :aria-label="__('Close')" @click="$emit('close')">×</button>
		</div>

		<p v-if="!list.supported.value" class="picker-notice" data-test="unsupported">
			{{ __("{0} can't share resources with this site yet.", [server]) }}
		</p>
		<template v-else>
			<input
				ref="searchRef"
				type="search"
				class="picker-search"
				:placeholder="__('Search resources')"
				:aria-label="__('Search resources')"
				aria-controls="resource-picker-options"
				:aria-activedescendant="activeId"
				:value="list.query.value"
				data-test="resource-search"
				@input="list.search($event.target.value)"
			/>

			<p v-if="!items.length && list.loading.value" class="picker-notice">{{ __("Loading resources…") }}</p>
			<div v-else-if="!items.length && list.error.value" class="picker-notice" data-test="error">
				{{ __("Couldn't load resources: {0}", [list.error.value]) }}
				<button
					v-if="list.reconnect.value"
					type="button"
					class="picker-link"
					data-test="reconnect"
					@click="$emit('reconnect', server)"
				>
					{{ __("Reconnect") }}
				</button>
				<button v-else type="button" class="picker-link" @click="list.load">{{ __("Retry") }}</button>
			</div>
			<p v-else-if="!items.length" class="picker-notice" data-test="empty">
				{{ list.query.value ? __("No resources match.") : __("{0} offers no resources.", [server]) }}
			</p>

			<ul v-else id="resource-picker-options" class="picker-options" role="listbox">
				<li
					v-for="(resource, index) in items"
					:id="optionId(index)"
					:key="resource.uri"
					:ref="(el) => (optionRefs[index] = el)"
					class="picker-option"
					:class="{
						'picker-option-active': index === activeIndex,
						'picker-option-attaching': attachingUris.includes(resource.uri),
					}"
					role="option"
					:aria-selected="index === activeIndex"
					:aria-disabled="attachingUris.includes(resource.uri)"
					data-test="resource-option"
					@mouseenter="activeIndex = index"
					@mousedown.prevent
					@click="pick(resource)"
				>
					<span class="option-name">{{ resourceDisplayName(resource) }}</span>
					<span
						v-if="attachingUris.includes(resource.uri)"
						class="option-desc"
						data-test="attaching"
					>{{ __("Attaching…") }}</span>
					<span v-if="resource.description" class="option-desc">{{ resource.description }}</span>
				</li>
			</ul>

			<p v-if="items.length && list.error.value" class="picker-notice">
				{{ __("Couldn't load more: {0}", [list.error.value]) }}
			</p>
			<button
				v-if="list.nextCursor.value"
				type="button"
				class="picker-link picker-more"
				:disabled="list.loading.value"
				data-test="load-more"
				@click="list.loadMore"
			>
				{{ list.loading.value ? __("Loading…") : __("Load more") }}
			</button>
		</template>
	</div>
</template>

<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from "vue";
import { resourceDisplayName, useResourceList } from "@/composables/useResourceAttach";
import { eventWithin } from "@/utils/eventPath";
import { __ } from "@/utils/i18n";

const props = defineProps({
	server: { type: String, required: true },
	// Resources of this server being read for attaching: shown as such, not picked again.
	attachingUris: { type: Array, default: () => [] },
});

const emit = defineEmits(["pick", "close", "reconnect"]);

const list = useResourceList(() => props.server);
const items = computed(() => list.items.value);
const rootRef = ref(null);
const searchRef = ref(null);
const optionRefs = ref([]);
const activeIndex = ref(0);

const optionId = (index) => `resource-picker-option-${index}`;
const activeId = computed(() => (items.value.length ? optionId(activeIndex.value) : undefined));

// A new search or server starts at the top; Load more keeps the place.
watch(items, (next, previous) => {
	if (!previous || next[0] !== previous[0]) activeIndex.value = 0;
	else activeIndex.value = Math.min(activeIndex.value, Math.max(next.length - 1, 0));
});

function pick(resource) {
	if (props.attachingUris.includes(resource.uri)) return;
	emit("pick", { server: props.server, uri: resource.uri, name: resourceDisplayName(resource) });
}

function move(step) {
	if (!items.value.length) return;
	activeIndex.value = (activeIndex.value + step + items.value.length) % items.value.length;
	nextTick(() => optionRefs.value[activeIndex.value]?.scrollIntoView?.({ block: "nearest" }));
}

function onKeydown(event) {
	if (event.key === "Escape") {
		event.preventDefault();
		emit("close");
	} else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
		event.preventDefault();
		move(event.key === "ArrowDown" ? 1 : -1);
	} else if (event.key === "Enter" && event.target === searchRef.value) {
		event.preventDefault();
		const resource = items.value[activeIndex.value];
		if (resource) pick(resource);
	}
}

// pointerdown, not click: the click on the + menu item that opened the picker is still
// propagating when the picker mounts, and would read as a click outside it.
function onPointerDownOutside(event) {
	if (!eventWithin(event, rootRef.value)) emit("close");
}

onMounted(() => {
	list.load();
	searchRef.value?.focus();
	document.addEventListener("pointerdown", onPointerDownOutside);
});

onUnmounted(() => document.removeEventListener("pointerdown", onPointerDownOutside));
</script>

<style scoped>
.resource-picker {
	position: absolute;
	bottom: calc(100% + 0.5rem);
	left: 0;
	width: min(24rem, 100%);
	display: flex;
	flex-direction: column;
	gap: 0.375rem;
	background: var(--ql-surface);
	border: 1px solid var(--ql-border);
	border-radius: 0.75rem;
	box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.15), 0 8px 10px -6px rgba(0, 0, 0, 0.1);
	padding: 0.5rem;
	z-index: 30;
}

.picker-header {
	display: flex;
	align-items: center;
	justify-content: space-between;
	padding: 0.125rem 0.375rem;
}

.picker-title {
	font-size: 0.8125rem;
	font-weight: 600;
	color: var(--ql-text);
}

.picker-close {
	background: transparent;
	border: none;
	color: var(--ql-text-muted);
	font-size: 1.125rem;
	line-height: 1;
	cursor: pointer;
}

.picker-search {
	width: 100%;
	padding: 0.5rem 0.625rem;
	background: var(--ql-bg);
	border: 1px solid var(--ql-border);
	border-radius: 0.5rem;
	color: var(--ql-text);
	font-size: 0.875rem;
	font-family: inherit;
	outline: none;
}

.picker-search:focus {
	border-color: var(--ql-accent);
}

.picker-options {
	max-height: 16rem;
	overflow-y: auto;
	margin: 0;
	padding: 0;
	list-style: none;
}

.picker-option {
	display: flex;
	flex-direction: column;
	gap: 0.125rem;
	padding: 0.5rem 0.625rem;
	border-radius: 0.5rem;
	cursor: pointer;
}

.picker-option-active {
	background: var(--ql-subtle);
}

.picker-option-attaching {
	cursor: progress;
	opacity: 0.7;
}

.option-name {
	font-size: 0.875rem;
	color: var(--ql-text);
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.option-desc {
	font-size: 0.75rem;
	color: var(--ql-text-muted);
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.picker-notice {
	margin: 0;
	padding: 0.5rem 0.625rem;
	font-size: 0.8125rem;
	color: var(--ql-text-muted);
}

.picker-link {
	background: transparent;
	border: none;
	padding: 0;
	color: var(--ql-accent);
	font-size: 0.8125rem;
	cursor: pointer;
}

.picker-more {
	align-self: flex-start;
	padding: 0.25rem 0.625rem;
}

.picker-link:disabled {
	color: var(--ql-text-muted);
	cursor: default;
}

[data-theme="dark"] .resource-picker,
.dark .resource-picker {
	box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.4), 0 8px 10px -6px rgba(0, 0, 0, 0.3);
}
</style>
