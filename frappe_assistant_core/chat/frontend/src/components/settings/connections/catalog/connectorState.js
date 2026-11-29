/**
 * What the catalog shows for a connector, read from AR's list_connectors
 * listing: per-app `state` ("connected" | "connected_manually" | "available")
 * and the plan gate (`plan_allowed`, `plan_reason`).
 */

import { __ } from "@/utils/i18n";

// Category chips earn their space only past this many connectors.
export const CHIPS_THRESHOLD = 8;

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
	// added by hand: a Connect button would open a drawer with nothing to choose.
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

/** A tile's state line: what is connected, or the plan a locked one needs.
 *  "" for a connector there is nothing yet to say about. AR's plan_reason is
 *  a machine payload, never shown as is. */
export function tileStateLine(connector) {
	const state = cardState(connector);
	if (state === "locked") {
		const plan = requiredPlan(connector.plan_reason);
		return plan ? __("Available on {0}", [plan]) : __("Not on your plan");
	}
	if (state !== "connected") return "";
	const count = connectedCount(connector);
	if (!count) return "";
	return count === 1 ? __("Connected · 1 app") : __("Connected · {0} apps", [count]);
}

export function isKeyConnector(connector) {
	return connector?.auth_mode === "user_key";
}

// GA is the unmarked default; Preview and Beta wear a badge.
export function releaseBadge(connector) {
	const label = connector?.release_label || "";
	return label && label !== "GA" ? label : "";
}

/** The apps ticked when the drawer opens: the admin's defaults among those
 *  still available, or every available app when none is marked default. */
export function defaultSelection(connector) {
	const available = apps(connector).filter((app) => app.state === "available");
	const preferred = available.filter((app) => app.selected_by_default);
	return (preferred.length ? preferred : available).map((app) => app.app_key);
}

/** What the sign-in will ask the user to allow: the ticked apps' permission
 *  lines, in listing order, each once. AR sends a list of lines
 *  (catalog.py `_permission_lines`); newline-joined text reads the same, and
 *  an AR before app permissions sends none. */
export function permissionsToAllow(connector, selectedKeys) {
	const ticked = new Set(selectedKeys);
	const lines = apps(connector)
		.filter((app) => ticked.has(app.app_key))
		.flatMap((app) => permissionLines(app.permissions));
	return [...new Set(lines)];
}

function permissionLines(value) {
	const lines = Array.isArray(value) ? value : String(value || "").split("\n");
	return lines.map((line) => String(line).trim()).filter(Boolean);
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
