<template>
	<section v-if="list.supported.value" class="resources-tab" data-test="resources-tab">
		<div v-if="reauthNeeded" class="resources-tab__reauth" data-test="reauth-prompt">
			<p class="resources-tab__notice">
				Reconnect {{ connection.server_name }} to see its resources — its access has expired.
			</p>
			<button
				type="button"
				class="resources-tab__button"
				data-test="reauth-reconnect"
				@click="$emit('reconnect', connection.server_name)"
			>
				Reconnect
			</button>
		</div>

		<template v-else>
			<input
				type="search"
				class="resources-tab__search"
				placeholder="Search resources"
				aria-label="Search resources"
				:value="list.query.value"
				data-test="search"
				@input="list.search($event.target.value)"
			/>

			<p v-if="!list.items.value.length && list.loading.value" class="resources-tab__notice" data-test="loading">
				Loading resources…
			</p>
			<div v-else-if="!list.items.value.length && list.error.value" data-test="error">
				<p class="resources-tab__notice">Couldn't load resources: {{ list.error.value }}</p>
				<button
					v-if="list.reconnect.value"
					type="button"
					class="resources-tab__button"
					data-test="error-reconnect"
					@click="$emit('reconnect', connection.server_name)"
				>
					Reconnect
				</button>
				<button v-else type="button" class="resources-tab__button" data-test="retry" @click="list.load">
					Retry
				</button>
			</div>
			<p v-else-if="!list.items.value.length" class="resources-tab__notice" data-test="empty">
				{{ list.query.value ? "No resources match." : `${connection.server_name} offers no resources.` }}
			</p>

			<ul v-else class="resources-tab__list">
				<li
					v-for="resource in list.items.value"
					:key="resource.uri"
					class="resources-tab__row"
					data-test="resource-row"
				>
					<div class="resources-tab__identity">
						<span class="resources-tab__name" data-test="resource-name">{{ displayName(resource) }}</span>
						<span class="resources-tab__meta" data-test="resource-meta">
							{{ resourceMeta(resource) }}
						</span>
						<span v-if="resource.description" class="resources-tab__meta resources-tab__description">
							{{ resource.description }}
						</span>
					</div>
					<button
						type="button"
						class="resources-tab__button"
						data-test="attach"
						@click="attach(resource)"
					>
						Attach in a new chat
					</button>
				</li>
			</ul>

			<p v-if="list.items.value.length && list.error.value" class="resources-tab__notice" data-test="more-error">
				Couldn't load more: {{ list.error.value }}
			</p>
			<button
				v-if="list.nextCursor.value"
				type="button"
				class="resources-tab__button"
				:disabled="list.loading.value"
				data-test="load-more"
				@click="list.loadMore"
			>
				{{ list.loading.value ? "Loading…" : "Load more" }}
			</button>
		</template>
	</section>
</template>

<script setup>
import { computed, onMounted, watch } from "vue";
import { useRouter } from "vue-router";
import { resourceDisplayName as displayName, useResourceList } from "@/composables/useResourceAttach";
import { needsReauth } from "./connectionStatus";

const props = defineProps({
	connection: { type: Object, required: true },
});

const emit = defineEmits(["reconnect", "unsupported"]);

const router = useRouter();
const list = useResourceList(() => props.connection.server_name);
const reauthNeeded = computed(() => needsReauth(props.connection));

function refresh() {
	if (!reauthNeeded.value) list.load();
}

onMounted(refresh);

// A reconnect can land after this tab mounts on the stale Token Expired row.
watch(() => props.connection.status, refresh);

watch(list.supported, (supported) => {
	if (!supported) emit("unsupported");
});

function formatSize(bytes) {
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
	return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// mimeType and size are optional on MCP resources: show only what is there.
function resourceMeta(resource) {
	const parts = [resource.mimeType, resource.size != null ? formatSize(resource.size) : null];
	return parts.filter(Boolean).join(" · ");
}

function attach(resource) {
	router.push({
		path: "/",
		query: {
			attach_server: props.connection.server_name,
			attach_uri: resource.uri,
			attach_name: displayName(resource),
		},
	});
}
</script>

<style scoped>
.resources-tab {
	display: flex;
	flex-direction: column;
	gap: var(--ql-space-3);
}

.resources-tab__notice {
	margin: 0;
	font-size: 0.8125rem;
	color: var(--ql-text-muted);
}

.resources-tab__reauth {
	display: flex;
	align-items: center;
	gap: var(--ql-space-3);
	padding: var(--ql-space-3) var(--ql-space-4);
	border: 1px solid var(--ql-border);
	border-radius: var(--ql-radius-md);
	background: var(--ql-subtle);
}

.resources-tab__search {
	padding: 8px 12px;
	border: 1px solid var(--ql-border);
	border-radius: var(--ql-radius-sm);
	background: transparent;
	font: inherit;
	font-size: 0.8125rem;
	color: var(--ql-text);
}

.resources-tab__list {
	display: flex;
	flex-direction: column;
	margin: 0;
	padding: 0;
	list-style: none;
	border: 1px solid var(--ql-border);
	border-radius: var(--ql-radius-md);
}

.resources-tab__row {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: var(--ql-space-3);
	padding: var(--ql-space-3) var(--ql-space-4);
}

.resources-tab__row + .resources-tab__row {
	border-top: 1px solid var(--ql-border);
}

.resources-tab__identity {
	display: flex;
	flex-direction: column;
	gap: 2px;
	min-width: 0;
}

.resources-tab__name {
	font-size: 0.875rem;
	color: var(--ql-text);
	overflow-wrap: anywhere;
}

.resources-tab__meta {
	font-size: 0.75rem;
	color: var(--ql-text-muted);
}

.resources-tab__description {
	display: -webkit-box;
	-webkit-line-clamp: 2;
	line-clamp: 2;
	-webkit-box-orient: vertical;
	overflow: hidden;
}

.resources-tab__button {
	flex-shrink: 0;
	align-self: flex-start;
	padding: 6px 12px;
	border: 1px solid var(--ql-border);
	border-radius: var(--ql-radius-sm);
	background: transparent;
	font: inherit;
	font-size: 0.8125rem;
	color: var(--ql-text);
	cursor: pointer;
}

.resources-tab__row .resources-tab__button {
	align-self: center;
}

.resources-tab__button:disabled {
	opacity: 0.5;
	cursor: default;
}
</style>
