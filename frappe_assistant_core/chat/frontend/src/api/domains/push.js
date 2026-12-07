import { baseCall, getCall, getCsrfToken } from "../_core";

const PUSH = "frappe_assistant_core.chat.api.push";

export const push = {
	status: () => getCall(`${PUSH}.get_push_status`),

	/** Save the user's switches for FAC Cloud's notifications; only the keys passed change. */
	topics: (patch) => baseCall(`${PUSH}.update_push_topics`, patch),

	key: () => baseCall(`${PUSH}.get_push_key`),

	subscribe: (subscription, deviceLabel) =>
		baseCall(`${PUSH}.subscribe`, { subscription, device_label: deviceLabel }),

	unsubscribe: (endpoint) => baseCall(`${PUSH}.unsubscribe`, { endpoint }),

	/**
	 * Report whether this screen is on view. `keepalive` lets the "hidden" report
	 * finish while the page is being backgrounded; a lost report only means one
	 * extra notification, so errors are ignored.
	 */
	presence: (clientId, visible) =>
		fetch(`/api/method/${PUSH}.set_presence`, {
			method: "POST",
			keepalive: true,
			credentials: "same-origin",
			headers: {
				"Content-Type": "application/json",
				"X-Frappe-CSRF-Token": getCsrfToken(),
				Accept: "application/json",
			},
			body: JSON.stringify({ client_id: clientId, visible }),
		}).catch(() => {}),
};
