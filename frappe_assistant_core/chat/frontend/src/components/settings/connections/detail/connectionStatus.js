// Status wording shared by the connection card and the detail header.

export function isEnabled(connection) {
	return connection.enabled !== false;
}

// AR sets Token Expired when a refresh fails: only a fresh interactive
// authorization restores it. Never the managed row — it refreshes itself, and
// AR would refuse a reconnect on the reserved name anyway.
export function needsReauth(connection) {
	return connection.status === "Token Expired" && !connection.managed;
}

export function statusLabel(connection) {
	if (!isEnabled(connection)) return "Off";
	if (connection.status === "Active") return "Connected";
	if (connection.status === "Token Expired") return "Access expired";
	return connection.status || "Unknown";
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
