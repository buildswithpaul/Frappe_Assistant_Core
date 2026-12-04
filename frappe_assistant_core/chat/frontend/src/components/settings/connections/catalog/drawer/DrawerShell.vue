<template>
	<div
		:class="['drawer-shell', FUI_SCOPE]"
		:data-layout="layout"
		:data-motion="motion"
		data-test="drawer"
		@click.self="$emit('close')"
	>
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

			<footer v-if="$slots.footer" class="drawer-shell__footer">
				<slot name="footer" />
			</footer>
		</aside>
		<div ref="overlayLayer" data-test="overlay-layer" />
	</div>
</template>

<script setup>
import { computed, inject, onBeforeUnmount, onMounted, provide, ref, toValue } from "vue";
import { FUI_SCOPE } from "@/constants/frappeUiScope";
import { PORTAL_TARGET_KEY } from "@/plugins/frappeUiPortal";
import { __ } from "@/utils/i18n";
import { useIsMobile } from "@/composables/useIsMobile";

// The drawer's furniture: blurred backdrop, panel, close control, an optional footer for the
// step's actions, focus trap, Escape and the page scroll lock. A floating side panel on desktop,
// a bottom sheet up to 640 px. The root carries the frappe-ui scope, so whatever a step puts
// inside (Button, Checkbox…) is styled.
// Shared by the add-an-app panel and the Connect by URL wizard.
defineProps({
	// The id of the heading the header slot renders.
	labelledby: { type: String, default: "" },
});

const emit = defineEmits(["close"]);

const FOCUSABLE =
	'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const panelRef = ref(null);

// A frappe-ui overlay a step opens (Dialog, Dropdown, Tooltip) teleports into the drawer's own
// layer, in its scope and theme: the page's portal host sits under the drawer's z-index.
const overlayLayer = ref(null);
const pageTarget = inject(PORTAL_TARGET_KEY, undefined);
provide(PORTAL_TARGET_KEY, () => overlayLayer.value ?? toValue(pageTarget));

const { isMobile } = useIsMobile(641);
const layout = computed(() => (isMobile.value ? "sheet" : "side"));

// Said once, when the panel opens: a user who changes the setting mid-panel gets it next time.
const motion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "none" : "slide";

let pageOverflow = "";

// Listened for on the document, not the panel: a step change can unmount the
// focused control (Test and add → review, Try again), leaving focus on <body>,
// where a panel listener would hear neither Escape nor Tab.
function onKeydown(event) {
	const panel = panelRef.value;
	if (!panel) return;
	// An open overlay keeps its own keys: Escape closes it (not the drawer) and its trap holds Tab.
	// Closing it returns focus to the control in the panel that opened it.
	if (overlayLayer.value?.contains(event.target)) return;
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
	--drawer-ease: cubic-bezier(0.32, 0.72, 0, 1);
	position: fixed;
	inset: 0;
	display: flex;
	justify-content: flex-end;
	/* The scrim every settings overlay uses (MemberDrawer): theme-neutral. */
	background: rgba(0, 0, 0, 0.45);
	-webkit-backdrop-filter: blur(1.5px);
	backdrop-filter: blur(1.5px);
	z-index: 1200;
}

/* Floating, 8px clear of the window edges, as in the approved mockup. */
.drawer-shell__panel {
	display: flex;
	flex-direction: column;
	width: min(480px, calc(100% - 16px));
	margin: 8px;
	height: calc(100% - 16px);
	overflow: hidden;
	background: var(--ql-surface);
	border: 1px solid var(--ql-border);
	border-radius: 16px;
	box-shadow: 0 28px 72px rgba(0, 0, 0, 0.2), 0 4px 14px rgba(0, 0, 0, 0.08);
}

.drawer-shell__panel:focus {
	outline: none;
}

/* A step's heading takes focus on a step change (useStepFocus): the accent ring for a keyboard
   user, nothing new for a mouse user. */
:deep([data-step-heading]:focus) {
	outline: none;
}

:deep([data-step-heading]:focus-visible) {
	outline: 2px solid var(--ql-accent);
	outline-offset: 2px;
}

.drawer-shell[data-motion="slide"] {
	animation: drawer-fade 0.25s ease-out;
}

.drawer-shell[data-motion="slide"] .drawer-shell__panel {
	animation: drawer-in-side 0.38s var(--drawer-ease);
}

.drawer-shell[data-layout="sheet"] {
	align-items: flex-end;
}

.drawer-shell[data-layout="sheet"] .drawer-shell__panel {
	width: 100%;
	height: auto;
	max-height: 85vh;
	max-height: 85dvh;
	margin: 0;
	border-width: 1px 0 0;
	border-radius: var(--ql-radius-xl) var(--ql-radius-xl) 0 0;
}

.drawer-shell[data-layout="sheet"][data-motion="slide"] .drawer-shell__panel {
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

/* The step's actions, kept in view however long the body scrolls. */
.drawer-shell__footer {
	display: flex;
	align-items: center;
	justify-content: flex-end;
	gap: var(--ql-space-2);
	flex: none;
	padding: 14px var(--ql-space-4);
	border-top: 1px solid var(--ql-border);
	background: var(--ql-surface);
}

.drawer-shell[data-layout="sheet"] .drawer-shell__footer {
	padding-bottom: max(14px, env(safe-area-inset-bottom));
}

@keyframes drawer-fade {
	from {
		opacity: 0;
	}
}

@keyframes drawer-in-side {
	from {
		transform: translateX(calc(100% + 24px));
	}
}

@keyframes drawer-in-sheet {
	from {
		transform: translateY(100%);
	}
}
</style>
