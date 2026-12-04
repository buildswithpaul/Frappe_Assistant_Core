<template>
	<!-- Scrim must live in the same stacking context as the drawer. Teleporting
	     it to <body> put it above `.app-root` (position:fixed), so taps never
	     reached Chat / Settings / recent threads. -->
	<div
		v-if="layout.drawerOpen || swiping"
		class="nav-scrim"
		:style="scrimStyle"
		@click="layout.closeDrawer()"
	></div>

	<aside
		ref="drawerRef"
		class="navigation-sidebar"
		:class="{ 'drawer-open': layout.drawerOpen, 'has-panel': showPanel }"
		:style="drawerStyle"
	>
		<NavRail
			:panel-collapsed="collapsed"
			@return-to-desk="returnToDesk"
			@open-settings="$emit('open-settings')"
			@toggle-sidebar="$emit('toggle-sidebar')"
		/>

		<ChatPanel
			v-if="showPanel"
			:sessions="ownChats ? drawerChats.sessions.value : sessions"
			:archived-sessions="ownChats ? drawerChats.archivedSessions.value : archivedSessions"
			:active-session-id="activeSessionId"
			:loading="ownChats ? drawerChats.loading.value : loading"
			:show-new-chat="userReady"
			@session-selected="onChat('select', 'session-selected', $event)"
			@new-chat="onChat('newChat', 'new-chat')"
			@delete-session="onChat('remove', 'delete-session', $event)"
			@continue-archived="onChat('continueArchived', 'continue-archived', $event)"
			@load-archived="onChat('loadArchived', 'load-archived')"
		/>
	</aside>
</template>

<script setup>
import { computed, ref, watch, onBeforeUnmount } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useUserStore } from "@/stores/userStore";
import { useLayoutStore } from "@/stores/layoutStore";
import { useNavToggle } from "@/composables/useNavToggle";
import { useDrawerSwipe } from "@/composables/useDrawerSwipe";
import { useDrawerChats } from "@/composables/useDrawerChats";
import { hapticTap } from "@/utils/haptics";
import NavRail from "./NavRail.vue";
import ChatPanel from "./ChatPanel.vue";
import { writeHandoff } from "@/utils/sessionHandoff";

const userStore = useUserStore();
const userReady = computed(
	() => userStore.registrationStatus === "ready" && userStore.isUserSetupComplete
);

const props = defineProps({
	sessions: {
		type: Array,
		default: () => [],
	},
	activeSessionId: {
		type: String,
		default: null,
	},
	collapsed: {
		type: Boolean,
		default: false,
	},
	loading: {
		type: Boolean,
		default: false,
	},
	archivedSessions: {
		type: Array,
		default: () => [],
	},
});

const emit = defineEmits([
	"session-selected",
	"new-chat",
	"open-settings",
	"toggle-sidebar",
	"delete-session",
	"continue-archived",
	"load-archived",
]);

const route = useRoute();

// Off-canvas drawer on mobile: close it whenever the route changes so tapping a
// nav item both navigates and dismisses the drawer.
const layout = useLayoutStore();
watch(() => route.fullPath, () => layout.closeDrawer());

// While the drawer is open: lock body scroll and close on Escape. Owned here so
// every view that renders the sidebar gets the behavior without per-view wiring.
function onDrawerKey(e) {
	if (e.key === "Escape") layout.closeDrawer();
}
watch(
	() => layout.drawerOpen,
	(open) => {
		document.body.style.overflow = open ? "hidden" : "";
		if (open) window.addEventListener("keydown", onDrawerKey);
		else window.removeEventListener("keydown", onDrawerKey);
	}
);
onBeforeUnmount(() => {
	document.body.style.overflow = "";
	window.removeEventListener("keydown", onDrawerKey);
	// A view unmounting mid-open (route change) must not strand the drawer flag
	// so the next view starts closed.
	layout.closeDrawer();
});

// Edge swipe opens the drawer and a swipe closes it, following the finger.
const drawerRef = ref(null);
const { isDrawerWidth } = useNavToggle();
const {
	dragging: swiping,
	drawerStyle,
	scrimStyle,
} = useDrawerSwipe({
	drawerRef,
	isOpen: computed(() => layout.drawerOpen),
	enabled: isDrawerWidth,
	onSettle(open) {
		if (open === layout.drawerOpen) return;
		if (open) {
			layout.openDrawer();
			hapticTap();
		} else {
			layout.closeDrawer();
		}
	},
});

const isChatRoute = computed(() => route.path.startsWith("/chat") || route.path === "/");
// The open drawer always shows the panel, from the first frame of a swipe so its
// width does not jump on release; collapse is a desktop-only choice. As a drawer (phone
// and tablet) it shows the chat list on every screen, not only chat.
const showPanel = computed(
	() => (isChatRoute.value || isDrawerWidth.value) && (!props.collapsed || layout.drawerOpen || swiping.value)
);

// Chat passes its list and handles its events; on other screens the drawer runs its own.
const ownChats = computed(() => !isChatRoute.value);
const drawerChats = useDrawerChats({ route, router: useRouter() });
function onChat(action, event, payload) {
	if (ownChats.value) drawerChats[action](payload);
	else emit(event, payload);
}
watch(
	[isDrawerWidth, ownChats],
	([drawer, own]) => {
		if (drawer && own) drawerChats.ensureLoaded();
	},
	{ immediate: true }
);

function returnToDesk() {
	// Store current session for the widget on the desk to pick up.
	// Same-tab navigation only — sessionStorage scopes the hand-off to this
	// tab so other tabs don't inherit the session id, and the stamped owner
	// keeps it from surviving into a different login.
	writeHandoff("faco_widget_session", props.activeSessionId, userStore.user);
	// Navigate to Frappe desk
	window.location.href = "/app";
}
</script>

<style scoped>
.navigation-sidebar {
	display: flex;
	flex-shrink: 0;
	background-color: var(--ql-surface);
	/* Fills .app-layout, which is already shorter than the viewport whenever a
	   notification banner is showing. A viewport height here would overflow it
	   and the route root's overflow:hidden would clip the user menu. */
	height: 100%;
}

/* Scrim behind the drawer. Sibling of the aside (not a child) so the drawer's
   translateX does not clip it. z-index stays below the aside so menu taps win. */
.nav-scrim {
	position: fixed;
	inset: 0;
	z-index: 40;
	background: rgba(0, 0, 0, 0.45);
}

/* --- Mobile / tablet: off-canvas drawer (< 1024px) holding rail + panel --- */
@media (max-width: 1023px) {
	.navigation-sidebar {
		position: fixed;
		top: 0;
		left: 0;
		z-index: 50;
		/* Rail only on non-chat routes; rail + panel where there are chats to list. */
		width: auto;
		/* Same unit when closed and open — % → px does not interpolate, so
		   the drawer could stay translated off-screen after hamburger. */
		transform: translateX(-100%);
		transition: transform 0.25s ease;
		/* Its own compositor layer from the start, so the first frames of a slide do not wait
		   for the drawer and its chat list to be painted into one. */
		will-change: transform;
	}
	.navigation-sidebar.has-panel {
		width: min(320px, 88vw);
	}
	.navigation-sidebar :deep(.chat-panel) {
		flex: 1;
		width: auto;
		min-width: 0;
	}
	.navigation-sidebar.drawer-open {
		transform: translateX(0%);
		box-shadow: 0 0 40px rgba(0, 0, 0, 0.25);
	}
}

/* --- Phone: the rail becomes a row along the bottom of the drawer, so chat titles get the
   drawer's full width and every icon is in thumb reach. The account menu opens upwards. --- */
@media (max-width: 640px) {
	.navigation-sidebar.has-panel {
		flex-direction: column-reverse;
		width: min(360px, 92vw);
	}
	.navigation-sidebar.has-panel :deep(.nav-rail) {
		flex-direction: row;
		width: 100%;
		height: auto;
		gap: 0;
		padding: 0.25rem 0.5rem max(0.25rem, env(safe-area-inset-bottom, 0px));
		border-right: none;
		border-top: 1px solid var(--ql-border);
	}
	.navigation-sidebar.has-panel :deep(.rail-group) {
		flex-direction: row;
		flex: 1 1 auto;
		justify-content: space-between;
		gap: 0;
		min-width: 0;
	}
	.navigation-sidebar.has-panel :deep(.rail-bottom) {
		flex: 0 1 auto;
		margin-top: 0;
		margin-left: 0.25rem;
	}
	.navigation-sidebar.has-panel :deep(.rail-item) {
		flex: 0 1 44px;
		min-width: 34px;
		height: 44px;
	}
	.navigation-sidebar.has-panel :deep(.user-avatar) {
		width: 40px;
		height: 40px;
	}
	.navigation-sidebar.has-panel :deep(.user-dropdown-menu) {
		left: auto;
		right: 0;
		bottom: calc(100% + 0.5rem);
	}
}
</style>
