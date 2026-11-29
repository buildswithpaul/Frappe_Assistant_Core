import { __ } from "@/utils/i18n";

// Status wording shared by the connection card and the detail header.

export function isEnabled(connection) {
	// AR sends a bool (assistant_runtime/api/users/mcp_servers.py:355); 0 is
	// tolerated for a raw Check value. A row that omits the field is enabled.
	return connection.enabled !== false && connection.enabled !== 0;
}

// AR sets Token Expired when a refresh fails: only a fresh interactive
// authorization restores it. Never the managed row — it refreshes itself, and
// AR would refuse a reconnect on the reserved name anyway.
export function needsReauth(connection) {
	return connection.status === "Token Expired" && !connection.managed;
}

export function statusLabel(connection) {
	if (!isEnabled(connection)) return __("Disabled");
	if (connection.status === "Active") return __("Connected");
	if (connection.status === "Token Expired") return __("Sign-in expired");
	if (connection.status === "Error") return __("Error");
	return connection.status ? __(connection.status) : __("Unknown");
}

export function statusClass(connection) {
	if (!isEnabled(connection)) return "is-neutral";
	if (connection.status === "Active") return "is-active";
	if (connection.status === "Error") return "is-error";
	if (connection.status === "Token Expired") return "is-token-expired";
	return "is-neutral";
}

// The address is an identity cue, not a string to read; the full URL belongs
// on a title attribute.
export function endpointHost(connection) {
	const url = connection.endpoint_url;
	if (!url) return "No endpoint set";
	try {
		return new URL(url).host;
	} catch {
		return url;
	}
}
