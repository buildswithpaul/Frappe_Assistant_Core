import { ref } from "vue";
import { api } from "@/api/client";
import { TOP_CONVERSATIONS } from "@/components/analytics/usage/usageHelpers";
import { latestOnly } from "@/utils/latestOnly";
import { logger } from "@/utils/logger";

/**
 * A list that is null until its reply arrives. A failure sets `failed` instead, so it never reads
 * as an empty list, and the reply to an earlier load is dropped.
 */
function useLatestList(failureMessage) {
	const rows = ref(null);
	const failed = ref(false);
	const startRequest = latestOnly();

	/** `request` is null when there is nothing to ask for. `pick` takes the rows from the reply. */
	async function load(request, pick = (reply) => reply) {
		const isLatest = startRequest();
		rows.value = null;
		failed.value = false;
		if (!request) return;
		try {
			const reply = await request();
			if (reply?.error) throw new Error(reply.error);
			if (isLatest()) rows.value = pick(reply);
		} catch (err) {
			logger.error(failureMessage, err);
			if (isLatest()) failed.value = true;
		}
	}

	return { rows, failed, load };
}

/** What the spend table's detail panel needs beyond the breakdown window. */
export function useSpenderDetails() {
	const conversations = useLatestList("Failed to load a member's conversations:");
	const runs = useLatestList("Failed to load Flow runs:");

	/** `userId` is null when the selected row is not a person. */
	function loadPersonConversations(userId, { start, end }) {
		const request = () => api.analytics.getConversations(start, end, { user: userId, limit: TOP_CONVERSATIONS });
		conversations.load(userId ? request : null, (reply) => reply.conversations || []);
	}

	/**
	 * Only a window with a Flow row shows runs. Flow's connection is not asked about: runs made
	 * before it left FAC Cloud still count.
	 */
	function loadFlowRuns({ start, end, spenders }) {
		const hasFlowRow = spenders.some((spender) => spender.kind === "flow");
		runs.load(hasFlowRow ? () => api.analytics.getFlowRuns(start, end) : null);
	}

	return {
		personConversations: conversations.rows,
		personConversationsFailed: conversations.failed,
		loadPersonConversations,
		flowRuns: runs.rows,
		flowRunsFailed: runs.failed,
		loadFlowRuns,
	};
}
