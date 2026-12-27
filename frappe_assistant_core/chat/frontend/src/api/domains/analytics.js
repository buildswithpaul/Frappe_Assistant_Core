import { getCall } from "../_core";

export const analytics = {
	getData: (days = 30) =>
		getCall("frappe_assistant_core.chat.api.get_analytics_data", {
			days,
		}),

	getMyUsage: (days = 30) =>
		getCall("frappe_assistant_core.chat.api.get_my_usage", {
			days,
		}),

	// Dates are YYYY-MM-DD, both included. Without `user`, everyone's conversations.
	getConversations: (startDate, endDate, { user = null, limit = 50, offset = 0 } = {}) =>
		getCall("frappe_assistant_core.chat.api.get_conversation_analytics", {
			start_date: startDate,
			end_date: endDate,
			user,
			limit,
			offset,
		}),

	getFlowRuns: (startDate, endDate) =>
		getCall("frappe_assistant_core.flow.fac_cloud.get_flow_runs", {
			start_date: startDate,
			end_date: endDate,
		}),

	getMessageCredits: (conversationId) =>
		getCall("frappe_assistant_core.chat.api.get_message_credits", {
			conversation_id: conversationId,
		}),
};
