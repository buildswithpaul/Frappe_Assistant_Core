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

// A row the person can act on: its sign-in expired, or it reports an error. A managed row that
// expires refreshes itself, so only the error counts there.
export function needsAttention(connection) {
	return needsReauth(connection) || connection.status === "Error";
}

// The status values AR sends for an AR User MCP Server row
// (ar_user_mcp_server.json `status` options), as literals so they extract.
const STATUS_LABELS = {
	Active: () => __("Connected"),
	Inactive: () => __("Inactive"),
	Error: () => __("Error"),
	"Token Expired": () => __("Sign-in expired"),
};

export function statusLabel(connection) {
	if (!isEnabled(connection)) return __("Disabled");
	const label = Object.hasOwn(STATUS_LABELS, connection.status) ? STATUS_LABELS[connection.status] : null;
	return label ? label() : __("Unknown");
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
	if (!url) return __("No endpoint set");
	try {
		return new URL(url).host;
	} catch {
		return url;
	}
}
