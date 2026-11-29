<template>
	<div class="drawer-shell" :data-layout="layout" data-test="drawer" @click.self="$emit('close')">
		<aside
			ref="panelRef"
			class="drawer-shell__panel"
			role="dialog"
			aria-modal="true"
			:aria-labelledby="labelledby"
			tabindex="-1"
		>
			<header class="drawer-shell__header">
				<div class="drawer-shell__heading"><slot name="header" /></div>
				<button
					type="button"
					class="drawer-shell__close"
					data-test="close"
					:aria-label="__('Close')"
					@click="$emit('close')"
				>
					<svg viewBox="0 0 14 14" class="drawer-shell__close-glyph" aria-hidden="true">
						<path d="M3.6 3.6 10.4 10.4M10.4 3.6 3.6 10.4" />
					</svg>
				</button>
			</header>

			<div class="drawer-shell__body">
				<slot />
			</div>
		</aside>
	</div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { __ } from "@/utils/i18n";
import { useIsMobile } from "@/composables/useIsMobile";

// The drawer's furniture: scrim, panel, close control, focus trap, Escape and
// the page scroll lock. A side panel on desktop, a bottom sheet up to 640 px.
defineProps({
	// The id of the heading the header slot renders.
	labelledby: { type: String, default: "" },
});

const emit = defineEmits(["close"]);

const FOCUSABLE =
	'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const panelRef = ref(null);
const { isMobile } = useIsMobile(641);
const layout = computed(() => (isMobile.value ? "sheet" : "side"));

let pageOverflow = "";

// Listened for on the document, not the panel: a step change can unmount the
// focused control (Test and add → review, Try again), leaving focus on <body>,
// where a panel listener would hear neither Escape nor Tab.
function onKeydown(event) {
	const panel = panelRef.value;
	if (!panel) return;
	if (event.key === "Escape") {
		// Captured first, so the settings page under the drawer never sees it.
		event.stopPropagation();
		emit("close");
		return;
	}
	if (event.key !== "Tab") return;
	const focusables = panel.querySelectorAll(FOCUSABLE);
	const active = document.activeElement;
	if (!focusables.length) {
		event.preventDefault();
		panel.focus();
		return;
	}
	const first = focusables[0];
	const last = focusables[focusables.length - 1];
	if (!panel.contains(active)) {
		event.preventDefault();
		(event.shiftKey ? last : first).focus();
	} else if (event.shiftKey && (active === first || active === panel)) {
		event.preventDefault();
		last.focus();
	} else if (!event.shiftKey && active === last) {
		event.preventDefault();
		first.focus();
	}
}

onMounted(() => {
	pageOverflow = document.body.style.overflow;
	document.body.style.overflow = "hidden";
	document.addEventListener("keydown", onKeydown, true);
	panelRef.value?.focus();
});

onBeforeUnmount(() => {
	document.removeEventListener("keydown", onKeydown, true);
	document.body.style.overflow = pageOverflow;
});
</script>

<style scoped>
.drawer-shell {
	position: fixed;
	inset: 0;
	display: flex;
	justify-content: flex-end;
	/* The scrim every settings overlay uses (WizardShell, MemberDrawer): theme-neutral. */
	background: rgba(0, 0, 0, 0.45);
	z-index: 1200;
}

.drawer-shell__panel {
	display: flex;
	flex-direction: column;
	width: 420px;
	max-width: 100%;
	height: 100%;
	overflow: hidden;
	background: var(--ql-surface);
	border-left: 1px solid var(--ql-border);
	animation: drawer-in-side 0.18s ease-out;
}

.drawer-shell__panel:focus {
	outline: none;
}

.drawer-shell[data-layout="sheet"] {
	align-items: flex-end;
}

.drawer-shell[data-layout="sheet"] .drawer-shell__panel {
	width: 100%;
	height: auto;
	max-height: 85vh;
	max-height: 85dvh;
	border-left: none;
	border-top: 1px solid var(--ql-border);
	border-radius: var(--ql-radius-xl) var(--ql-radius-xl) 0 0;
	animation-name: drawer-in-sheet;
}

.drawer-shell__header {
	display: flex;
	align-items: flex-start;
	gap: var(--ql-space-3);
	flex: none;
	padding: var(--ql-space-4) var(--ql-space-3) var(--ql-space-4) var(--ql-space-6);
	border-bottom: 1px solid var(--ql-border);
}

.drawer-shell__heading {
	flex: 1;
	min-width: 0;
}

.drawer-shell__close {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	flex: none;
	width: 1.75rem;
	height: 1.75rem;
	padding: 0;
	background: none;
	border: none;
	border-radius: var(--ql-radius-sm);
	color: var(--ql-text-muted);
	cursor: pointer;
}

.drawer-shell__close:hover {
	background: var(--ql-subtle);
	color: var(--ql-text);
}

.drawer-shell__close:focus-visible {
	outline: 2px solid var(--ql-accent);
	outline-offset: 1px;
}

.drawer-shell__close-glyph {
	width: 0.75rem;
	height: 0.75rem;
	fill: none;
	stroke: currentColor;
	stroke-width: 1.6;
	stroke-linecap: round;
}

.drawer-shell__body {
	display: flex;
	flex-direction: column;
	gap: var(--ql-space-4);
	flex: 1;
	min-height: 0;
	padding: var(--ql-space-4) var(--ql-space-6) var(--ql-space-6);
	overflow-y: auto;
	overscroll-behavior: contain;
}

@keyframes drawer-in-side {
	from {
		transform: translateX(24px);
		opacity: 0;
	}
}

@keyframes drawer-in-sheet {
	from {
		transform: translateY(24px);
		opacity: 0;
	}
}

@media (prefers-reduced-motion: reduce) {
	.drawer-shell__panel {
		animation: none;
	}
}
</style>
