/**
 * Where a site is with FAC Cloud in Flow, and how the page names it. Pure: no Vue, no network.
 */
import { __ } from "@/utils/i18n";

/**
 * `status` is get_flow_status; `usage` is AR's usage.flow (null on an AR that predates it).
 * An unregistered site is "not_connected" whatever Flow holds: nothing can be turned on yet.
 */
export function flowState(status, registered, usage) {
	if (!registered) return "not_connected";
	if (status?.using_fac_cloud) return usage?.paused ? "paused" : "on";
	if (status?.other_server) return "other_server";
	return "ready";
}

export function chipFor(state) {
	return {
		not_connected: { theme: "gray", label: __("Not connected") },
		ready: { theme: "blue", label: __("Ready") },
		on: { theme: "green", label: __("On") },
		paused: { theme: "amber", label: __("Paused: out of credits") },
		other_server: { theme: "gray", label: __("Uses another server") },
	}[state];
}

/** The line under step 3: the models by the names Flow shows, once Flow uses them. */
export function modelsLine(models) {
	if (models?.chat && models?.helper) {
		return __("Flow's Assistant chats on {0}, and quick tasks use {1}.", [models.chat, models.helper]);
	}
	return __("Flow's Assistant chats on FAC Cloud's models, and quick tasks use its fast model.");
}
