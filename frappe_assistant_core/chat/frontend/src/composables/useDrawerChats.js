import { computed } from "vue";
import { useChatStore } from "@/stores/chatStore";
import { useChatSessionActions } from "@/composables/useChatSessionActions";

/**
 * The drawer's chat list on screens that do not pass one (Pages, Settings, Agents and the
 * rest), so the drawer on a phone or tablet looks and works the same on every screen. Reads
 * the chat store and acts on it as ChatView does; a new chat opens the chat home.
 *
 * @param {{ route: import('vue-router').RouteLocationNormalizedLoaded, router: import('vue-router').Router }} deps
 */
export function useDrawerChats({ route, router }) {
	const chatStore = useChatStore();
	const newChat = () => router.push("/chat");
	const { handleSessionSelect, handleDeleteSession, handleContinueArchived } = useChatSessionActions({
		chatStore,
		route,
		router,
		handleNewChat: newChat,
	});

	/** Load the list once, for someone who opened the app on a screen other than chat. */
	function ensureLoaded() {
		if (!chatStore.sessions.length && !chatStore.isLoading) chatStore.loadSessions();
	}

	return {
		sessions: computed(() => chatStore.sortedSessions),
		archivedSessions: computed(() => chatStore.archivedSessions),
		loading: computed(() => chatStore.isLoading),
		select: handleSessionSelect,
		newChat,
		remove: handleDeleteSession,
		continueArchived: handleContinueArchived,
		loadArchived: () => chatStore.loadArchivedSessions(),
		ensureLoaded,
	};
}
