<template>
	<div ref="root" class="row-menu" @click.stop @keydown="onKeydown">
		<button
			ref="trigger"
			type="button"
			class="row-menu__trigger"
			aria-haspopup="menu"
			:aria-expanded="open ? 'true' : 'false'"
			:aria-label="label"
			:disabled="disabled"
			data-test="row-menu-trigger"
			@click="toggle"
		>
			<span aria-hidden="true">⋯</span>
		</button>
		<div
			v-if="open"
			ref="menu"
			class="row-menu__menu"
			:class="{ 'row-menu__menu--start': alignStart }"
			role="menu" :aria-label="label" data-test="row-menu">
			<button
				v-for="item in items"
				:key="item.key"
				ref="itemEls"
				type="button"
				role="menuitem"
				tabindex="-1"
				class="row-menu__item"
				:class="{ 'row-menu__item--danger': item.danger }"
				:data-test="item.key"
				@click="choose(item.key)"
			>
				{{ item.label }}
			</button>
		</div>
	</div>
</template>

<script>
import { ref } from "vue";

// Shared by every RowMenu (a plain <script> runs once per module, not per instance). The root's
// @click.stop keeps one menu's trigger click from reaching another's document listener, so menus
// close each other through this instead.
const activeMenu = ref(null);
</script>

<script setup>
import { nextTick, onBeforeUnmount, watch } from "vue";
import { eventWithin } from "@/utils/eventPath";

// The closest the panel may come to the viewport's left edge, in px.
const EDGE_GAP = 8;

const props = defineProps({
	// [{ key, label, danger? }]; the label is already translated by the caller.
	items: { type: Array, required: true },
	// The trigger's aria-label.
	label: { type: String, required: true },
	disabled: { type: Boolean, default: false },
});

const emit = defineEmits(["select"]);

const root = ref(null);
const trigger = ref(null);
const menu = ref(null);
const itemEls = ref([]);
const open = ref(false);
// The panel hangs from the trigger's right edge; a trigger near the left edge flips it to hang from the left.
const alignStart = ref(false);
const self = Symbol("row-menu");

function focusItem(index) {
	const count = itemEls.value.length;
	if (count) itemEls.value[(index + count) % count].focus();
}

async function openMenu() {
	alignStart.value = false;
	open.value = true;
	activeMenu.value = self;
	await nextTick();
	if (menu.value && menu.value.getBoundingClientRect().left < EDGE_GAP) alignStart.value = true;
	focusItem(0);
}

function close({ restoreFocus = true } = {}) {
	if (!open.value) return;
	open.value = false;
	if (activeMenu.value === self) activeMenu.value = null;
	if (restoreFocus) trigger.value?.focus();
}

function toggle() {
	if (open.value) close();
	else openMenu();
}

function choose(key) {
	close();
	emit("select", key);
}

function onKeydown(event) {
	if (!open.value) return;
	const at = itemEls.value.indexOf(event.target);
	if (event.key === "Escape") {
		event.preventDefault();
		event.stopPropagation();
		close();
	} else if (event.key === "ArrowDown") {
		event.preventDefault();
		focusItem(at + 1);
	} else if (event.key === "ArrowUp") {
		event.preventDefault();
		focusItem(at - 1);
	} else if (event.key === "Enter" && at >= 0) {
		event.preventDefault();
		choose(props.items[at].key);
	} else if (event.key === "Tab") {
		close({ restoreFocus: false });
	}
}

// composedPath() through eventWithin: inside the Desk widget's shadow root the
// event's target is retargeted to the host, so contains(target) would misfire.
function onDocumentClick(event) {
	if (!eventWithin(event, root.value)) close({ restoreFocus: false });
}

watch(activeMenu, (current) => {
	if (current !== self && open.value) close({ restoreFocus: false });
});

watch(open, (isOpen) => {
	if (isOpen) document.addEventListener("click", onDocumentClick);
	else document.removeEventListener("click", onDocumentClick);
});

onBeforeUnmount(() => {
	document.removeEventListener("click", onDocumentClick);
	if (activeMenu.value === self) activeMenu.value = null;
});
</script>

<style scoped>
.row-menu {
	position: relative;
	flex-shrink: 0;
}

.row-menu__trigger {
	width: 2rem;
	height: 2rem;
	padding: 0;
	border: 1px solid transparent;
	border-radius: var(--ql-radius-sm);
	background: none;
	font: inherit;
	font-size: 1.125rem;
	line-height: 1;
	color: var(--ql-text-secondary);
	cursor: pointer;
}

.row-menu__trigger:hover:not(:disabled),
.row-menu__trigger[aria-expanded="true"] {
	border-color: var(--ql-border);
	color: var(--ql-text);
}

.row-menu__trigger:focus-visible,
.row-menu__item:focus-visible {
	outline: 2px solid var(--ql-accent);
	outline-offset: 1px;
}

.row-menu__trigger:disabled {
	opacity: 0.45;
	cursor: default;
}

.row-menu__menu {
	position: absolute;
	top: 100%;
	right: 0;
	z-index: 20;
	min-width: 10rem;
	max-width: calc(100vw - 1rem);
	padding: 0.25rem;
	background: var(--ql-surface);
	border: 1px solid var(--ql-border);
	border-radius: 0.5rem;
	box-shadow: 0 4px 12px rgba(0, 0, 0, 0.12);
}

.row-menu__menu--start {
	right: auto;
	left: 0;
}

.row-menu__item {
	display: block;
	width: 100%;
	padding: 0.375rem 0.5rem;
	font: inherit;
	font-size: 0.8125rem;
	text-align: left;
	color: var(--ql-text);
	background: none;
	border: none;
	border-radius: 0.375rem;
	cursor: pointer;
}

.row-menu__item:hover,
.row-menu__item:focus-visible {
	background-color: var(--ql-subtle);
}

.row-menu__item--danger {
	color: var(--ql-danger);
}
</style>
