import { ref } from "vue";
import { api } from "@/api/client";
import { useToast } from "@/composables/useToast";
import { __ } from "@/utils/i18n";
import { latestOnly } from "@/utils/latestOnly";

const CONVERSATION_PAGE_SIZE = 50;
const noPage = () => ({ total: 0, limit: CONVERSATION_PAGE_SIZE, offset: 0, has_more: false });

/**
 * @param {{ scope?: "workspace" | "me" }} options  "me" reads only the session user's own usage
 *   and leaves the workspace-only conversation calls inert.
 */
export function useAnalyticsData({ scope = "workspace" } = {}) {
	const isOwnScope = scope === "me";
	const { showError } = useToast();
	// --- Aggregate analytics state ---
	const loading = ref(true);
	const error = ref(null);
	const data = ref(null);

	async function loadData() {
		loading.value = true;
		error.value = null;
		try {
			const result = await (isOwnScope ? api.analytics.getMyUsage() : api.analytics.getData());
			if (result?.error) {
				error.value = result.error;
			} else {
				data.value = result;
			}
		} catch (e) {
			error.value = e.message || "Failed to load analytics data";
		} finally {
			loading.value = false;
		}
	}

	// --- Conversation list state ---
	const conversations = ref([]);
	const conversationsPagination = ref(noPage());
	const conversationsLoading = ref(false);
	// The list's own failure: `error` is the page's, and would take everything else with it.
	const conversationsError = ref(null);
	const startListRequest = latestOnly();
	let listDates = null;
	let listOffset = 0;

	/** The conversations of the dates `{start, end}`; a later offset appends the next page. */
	async function loadConversations(dates, offset = 0) {
		if (isOwnScope) return;
		const isLatest = startListRequest();
		listOffset = offset;
		conversationsError.value = null;
		if (offset === 0) {
			listDates = dates;
			conversations.value = [];
			conversationsPagination.value = noPage();
		}
		conversationsLoading.value = true;
		try {
			const result = await api.analytics.getConversations(dates.start, dates.end, {
				limit: CONVERSATION_PAGE_SIZE,
				offset,
			});
			if (result?.error) throw new Error(result.error);
			if (!isLatest()) return;
			conversations.value = [...conversations.value, ...(result.conversations || [])];
			conversationsPagination.value = result.pagination || conversationsPagination.value;
		} catch (e) {
			if (isLatest()) conversationsError.value = e.message || "Failed to load conversations";
		} finally {
			if (isLatest()) conversationsLoading.value = false;
		}
	}

	function loadMoreConversations() {
		const { has_more, limit, offset } = conversationsPagination.value;
		if (has_more && !conversationsLoading.value) loadConversations(listDates, offset + limit);
	}

	/** Asks again for the page that failed. */
	function retryConversations() {
		loadConversations(listDates, listOffset);
	}

	// --- Conversation drill-down state ---
	const selectedConversation = ref(null);
	const conversationMessages = ref([]);
	const messagesLoading = ref(false);

	async function loadMessageCredits(conversationId) {
		if (isOwnScope) return;
		messagesLoading.value = true;
		try {
			const result = await api.analytics.getMessageCredits(conversationId);
			if (result?.error) {
				showError(result.error);
				return;
			}
			selectedConversation.value = {
				conversation_id: result.conversation_id,
				title: result.title,
				user_id: result.user_id,
				created_at: result.created_at,
				total_credits: result.total_credits,
				total_messages: result.total_messages,
			};
			conversationMessages.value = result.messages || [];
		} catch (e) {
			showError(e.message || __("Failed to load message credits"));
		} finally {
			messagesLoading.value = false;
		}
	}

	function clearDrillDown() {
		selectedConversation.value = null;
		conversationMessages.value = [];
	}

	return {
		// Aggregate
		loading,
		error,
		data,
		loadData,
		// Conversations
		conversations,
		conversationsPagination,
		conversationsLoading,
		conversationsError,
		loadConversations,
		loadMoreConversations,
		retryConversations,
		// Drill-down
		selectedConversation,
		conversationMessages,
		messagesLoading,
		loadMessageCredits,
		clearDrillDown,
	};
}
