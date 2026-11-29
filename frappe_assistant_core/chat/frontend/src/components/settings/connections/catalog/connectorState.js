/**
 * What the catalog shows for a connector, read from AR's list_connectors
 * listing: per-app `state` ("connected" | "connected_manually" | "available")
 * and the plan gate (`plan_allowed`, `plan_reason`).
 */

// Search and category chips earn their space only past this many connectors.
export const SEARCH_THRESHOLD = 8;

const apps = (connector) => connector?.apps || [];

export const isAppConnected = (app) => app.state === "connected" || app.state === "connected_manually";

// Apps already reachable, through the catalog or added by hand.
export function connectedCount(connector) {
	return apps(connector).filter(isAppConnected).length;
}

export function hasAppsToAdd(connector) {
	return apps(connector).some((app) => app.state === "available");
}

export function cardState(connector) {
	if (connector?.plan_allowed === false) return "locked";
	// Nothing left to add reads as connected too, even when every app was
	// added by hand: a Connect button would open a sheet with nothing to choose.
	return connectedCount(connector) || !hasAppsToAdd(connector) ? "connected" : "connect";
}

/**
 * The plan a locked connector needs, read from AR's machine `plan_reason`: the
 * RuntimeGate payload of comma-joined key=value pairs, such as
 * "required_plan=Enterprise,current_plan=Team Basic". "" when it names none.
 */
export function requiredPlan(planReason) {
	for (const pair of String(planReason || "").split(",")) {
		const [key, ...rest] = pair.split("=");
		if (key.trim() === "required_plan") return rest.join("=").trim();
	}
	return "";
}

export function isKeyConnector(connector) {
	return connector?.auth_mode === "user_key";
}

// GA is the unmarked default; Preview and Beta wear a badge.
export function releaseBadge(connector) {
	const label = connector?.release_label || "";
	return label && label !== "GA" ? label : "";
}

/** The apps ticked when the sheet opens: the admin's defaults among those
 *  still available, or every available app when none is marked default. */
export function defaultSelection(connector) {
	const available = apps(connector).filter((app) => app.state === "available");
	const preferred = available.filter((app) => app.selected_by_default);
	return (preferred.length ? preferred : available).map((app) => app.app_key);
}

export function categoriesOf(connectors) {
	return [...new Set(connectors.map((c) => c.category).filter(Boolean))].sort();
}

export function filterConnectors(connectors, { query = "", category = "" } = {}) {
	const needle = query.trim().toLowerCase();
	return connectors.filter((c) => {
		if (category && c.category !== category) return false;
		if (!needle) return true;
		return [c.title, c.publisher, c.short_description].some((text) =>
			(text || "").toLowerCase().includes(needle)
		);
	});
}

/** Tools the granted apps of a connector session add to every conversation. */
export function grantedToolCount(sessionApps) {
	return (sessionApps || [])
		.filter((app) => app.granted)
		.reduce((total, app) => total + (app.tool_count || 0), 0);
}
