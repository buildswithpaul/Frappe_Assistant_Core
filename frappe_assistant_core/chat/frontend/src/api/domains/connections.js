import { baseCall, getCall } from "../_core";

const BASE = "frappe_assistant_core.chat.api.connections";
const CAPABILITIES = "frappe_assistant_core.chat.api.connection_capabilities";
const CONNECTORS = "frappe_assistant_core.chat.api.connectors";

export const connections = {
	list: () => getCall(`${BASE}.list_connections`),

	add: (payload) => baseCall(`${BASE}.add_connection`, payload),

	remove: (server_name) => baseCall(`${BASE}.remove_connection`, { server_name }),

	setEnabled: (server_name, enabled) =>
		baseCall(`${BASE}.set_connection_enabled`, {
			server_name,
			enabled: enabled ? 1 : 0,
		}),

	test: (server_name) => baseCall(`${BASE}.test_connection`, { server_name }),

	setToolVisibility: (server_name, blocked_tools) =>
		baseCall(`${BASE}.set_tool_visibility`, { server_name, blocked_tools }),

	beginConnect: (endpoint_url, client_id = null, client_secret = null) =>
		baseCall(`${BASE}.begin_connect`, { endpoint_url, client_id, client_secret }),

	getConnectSession: (handle) => getCall(`${BASE}.get_connect_session`, { handle }),

	commitConnect: (handle, server_name) =>
		baseCall(`${BASE}.commit_connect`, { handle, server_name }),

	abandonConnect: (handle) => baseCall(`${BASE}.abandon_connect`, { handle }),

	beginReauth: (server_name, client_id = null, client_secret = null) =>
		baseCall(`${BASE}.begin_reauth`, { server_name, client_id, client_secret }),

	listSkills: (server_name) => getCall(`${CAPABILITIES}.list_connection_skills`, { server_name }),

	setSkillVisibility: (server_name, blocked_skills) =>
		baseCall(`${CAPABILITIES}.set_connection_skill_visibility`, { server_name, blocked_skills }),

	listResources: (server_name, { cursor = null, query = null } = {}) =>
		getCall(`${CAPABILITIES}.list_connection_resources`, { server_name, cursor, query }),

	readResource: (server_name, uri, name = null) =>
		baseCall(`${CAPABILITIES}.read_connection_resource`, { server_name, uri, name }),

	listConnectors: () => getCall(`${CONNECTORS}.list_connectors`),

	beginConnectorConnect: (connector, app_keys, api_key = null) =>
		baseCall(`${CONNECTORS}.begin_connector_connect`, { connector, app_keys, api_key }),
};
