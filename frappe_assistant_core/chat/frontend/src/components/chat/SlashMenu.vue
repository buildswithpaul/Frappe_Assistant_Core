<template>
	<div v-if="open" class="slash-menu" role="listbox" aria-label="Templates">
		<div v-for="section in sections" :key="section.key" class="menu-section">
			<div class="section-label">
				<span v-if="section.icon" class="section-icon">{{ section.icon }}</span>
				{{ section.label }}
			</div>
			<button
				v-for="(t, i) in section.items"
				:key="`${section.key}-${t.name}`"
				:ref="(el) => setRowRef(el, section.startIndex + i)"
				class="menu-row"
				:class="{ 'menu-row-active': activeIndex === section.startIndex + i }"
				role="option"
				:aria-selected="activeIndex === section.startIndex + i"
				@mouseenter="activeIndex = section.startIndex + i"
				@mousedown.prevent="pick(t)"
			>
				<span class="row-icon">{{ iconFor(t) }}</span>
				<span class="row-body">
					<span class="row-title">{{ promptLabel(t) }}</span>
					<span v-if="t.description" class="row-desc">{{ t.description }}</span>
				</span>
				<span class="row-enter" aria-hidden="true">⏎</span>
			</button>
		</div>

		<button
			v-if="connections.loaded && !connections.hasExternal"
			class="connect-hint"
			@mousedown.prevent="$emit('open-connections')"
		>
			Connect GitHub, Notion… to add commands here
		</button>

		<div v-if="totalCount === 0" class="menu-empty">
			No templates match <span class="empty-query">{{ query || "…" }}</span>
		</div>

		<div class="menu-footer">
			<span><kbd>↑</kbd><kbd>↓</kbd> navigate</span>
			<span><kbd>⏎</kbd> select</span>
			<span><kbd>esc</kbd> close</span>
			<button
				v-if="showBrowseAll"
				class="browse-all-btn"
				@mousedown.prevent="$emit('browse-all')"
			>
				Browse all →
			</button>
		</div>
	</div>
</template>

<script setup>
import { computed, ref, watch, nextTick } from "vue";
import { useTemplateStore } from "@/stores/templateStore";
import { useConnectionsStore } from "@/stores/connectionsStore";
import { promptLabel } from "@/utils/promptLabel";
import { PACK_META, groupTemplates, toSections } from "./slashGroups";
import { storeToRefs } from "pinia";

const props = defineProps({
	open: { type: Boolean, default: false },
	query: { type: String, default: "" },
	showBrowseAll: { type: Boolean, default: true },
});

const emit = defineEmits(["pick", "close", "browse-all", "open-connections"]);

const templateStore = useTemplateStore();
const { templates, pinnedNames } = storeToRefs(templateStore);

const activeIndex = ref(0);
const rowRefs = ref([]);

function setRowRef(el, idx) {
	if (el) rowRefs.value[idx] = el;
}

const CATEGORY_ICONS = {
	"data-quality": "🔍",
	documentation: "📄",
	"sales-crm": "📊",
	"hr-payroll": "👥",
	purchasing: "📦",
	manufacturing: "🏭",
};

function iconFor(t) {
	if (t?.pack && PACK_META[t.pack]) return PACK_META[t.pack].icon;
	return CATEGORY_ICONS[t?.category] || "📋";
}

const connections = useConnectionsStore();

// Null until the list is known: an unloaded, failed or unreachable list says
// nothing about which servers work, so no server prompt is withheld on it.
const usableServers = computed(() =>
	connections.loaded && !connections.arUnreachable ? connections.usable.map((c) => c.server_name) : null
);

const sections = computed(() =>
	toSections(
		groupTemplates(templates.value, {
			pinned: pinnedNames.value,
			usableServers: usableServers.value,
			managedServers: connections.usable.filter((c) => c.managed).map((c) => c.server_name),
			query: props.query,
		})
	)
);

const flatRows = computed(() => sections.value.flatMap((s) => s.items));
const totalCount = computed(() => flatRows.value.length);
const activeTemplate = computed(() => flatRows.value[activeIndex.value]);

watch(
	() => props.query,
	() => {
		activeIndex.value = 0;
	}
);
watch(
	() => props.open,
	(v) => {
		if (!v) return;
		activeIndex.value = 0;
		// Prompts come from connected servers; load() dedupes if already loaded or in flight.
		connections.load();
	}
);

// Rows can drop while the menu is open (the connection list arrives); keep the
// highlight on a row that exists.
watch(totalCount, (count) => {
	if (activeIndex.value >= count) activeIndex.value = Math.max(count - 1, 0);
});

watch(activeIndex, () => {
	nextTick(() => {
		const el = rowRefs.value[activeIndex.value];
		if (el && el.scrollIntoView) {
			el.scrollIntoView({ block: "nearest" });
		}
	});
});

function move(delta) {
	if (totalCount.value === 0) return;
	activeIndex.value = (activeIndex.value + delta + totalCount.value) % totalCount.value;
}

function pickActive() {
	const t = activeTemplate.value;
	if (t) pick(t);
}

function pick(t) {
	emit("pick", t);
}

defineExpose({ move, pickActive });
</script>

<style scoped>
.slash-menu {
	position: relative;
	left: 0;
	right: 0;
	bottom: calc(100% + 0.375rem);
	background: var(--ql-surface);
	border: 1px solid var(--ql-border);
	border-radius: 0.75rem;
	box-shadow: 0 12px 32px rgba(0, 0, 0, 0.12), 0 2px 6px rgba(0, 0, 0, 0.06);
	max-height: 22rem;
	overflow-y: auto;
	z-index: 30;
	padding: 0.375rem;
	animation: menu-pop 0.12s ease-out;
}

@keyframes menu-pop {
	from {
		opacity: 0;
		transform: translateY(4px);
	}
	to {
		opacity: 1;
		transform: translateY(0);
	}
}

.menu-section + .menu-section {
	margin-top: 0.25rem;
	border-top: 1px solid var(--ql-border);
	padding-top: 0.375rem;
}

.section-label {
	display: flex;
	align-items: center;
	gap: 0.375rem;
	font-size: 0.625rem;
	font-weight: 600;
	text-transform: uppercase;
	letter-spacing: 0.05em;
	color: var(--ql-text-muted);
	padding: 0.375rem 0.625rem 0.25rem;
}

.section-icon {
	font-size: 0.875rem;
	line-height: 1;
}

.menu-row {
	display: flex;
	align-items: center;
	gap: 0.625rem;
	width: 100%;
	padding: 0.5rem 0.625rem;
	background: transparent;
	border: none;
	border-radius: 0.5rem;
	color: var(--ql-text);
	text-align: left;
	cursor: pointer;
	transition: background 0.1s ease;
}

.menu-row-active {
	background: var(--ql-subtle);
}

.row-icon {
	font-size: 1rem;
	line-height: 1;
	flex-shrink: 0;
}

.row-body {
	flex: 1;
	min-width: 0;
	display: flex;
	flex-direction: column;
	gap: 0.125rem;
}

.row-title {
	font-size: 0.875rem;
	font-weight: 500;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.row-desc {
	font-size: 0.75rem;
	color: var(--ql-text-muted);
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.row-enter {
	font-size: 0.75rem;
	color: var(--ql-text-muted);
	opacity: 0;
	transition: opacity 0.1s ease;
	flex-shrink: 0;
}

.menu-row-active .row-enter {
	opacity: 1;
}

.connect-hint {
	display: block;
	width: 100%;
	margin-top: 0.25rem;
	padding: 0.5rem 0.625rem;
	background: transparent;
	border: none;
	border-top: 1px solid var(--ql-border);
	color: var(--ql-accent);
	font-size: 0.75rem;
	text-align: left;
	cursor: pointer;
}

.connect-hint:hover {
	text-decoration: underline;
}

.menu-empty {
	padding: 1rem 0.75rem;
	font-size: 0.8125rem;
	color: var(--ql-text-muted);
	text-align: center;
}

.empty-query {
	font-family: "SF Mono", "Monaco", "Cascadia Code", monospace;
	color: var(--ql-text);
	padding: 0.0625rem 0.25rem;
	background: var(--ql-subtle);
	border-radius: 0.25rem;
}

.menu-footer {
	display: flex;
	align-items: center;
	gap: 0.75rem;
	padding: 0.5rem 0.625rem 0.375rem;
	margin-top: 0.25rem;
	border-top: 1px solid var(--ql-border);
	font-size: 0.6875rem;
	color: var(--ql-text-muted);
}

.menu-footer kbd {
	display: inline-block;
	padding: 0.0625rem 0.25rem;
	background: var(--ql-bg);
	border: 1px solid var(--ql-border);
	border-radius: 0.25rem;
	font-family: inherit;
	font-size: 0.6875rem;
	line-height: 1;
	margin-right: 0.125rem;
}

.browse-all-btn {
	margin-left: auto;
	background: transparent;
	border: none;
	color: var(--ql-accent);
	font-size: 0.6875rem;
	font-weight: 500;
	cursor: pointer;
	padding: 0;
}

.browse-all-btn:hover {
	text-decoration: underline;
}

[data-theme="dark"] .slash-menu,
.dark .slash-menu {
	box-shadow: 0 12px 32px rgba(0, 0, 0, 0.5), 0 2px 6px rgba(0, 0, 0, 0.3);
}

[data-theme="dark"] .menu-footer kbd,
.dark .menu-footer kbd {
	background: rgba(0, 0, 0, 0.3);
}
</style>
