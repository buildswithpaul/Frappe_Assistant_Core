import { baseCall, getCall } from "../_core";

// The FACO widget in other Frappe apps (chat/api/settings/embed.py). System Manager only.
export const embedApps = {
	list: () => getCall("frappe_assistant_core.chat.api.settings.embed.get_embed_apps"),

	setEnabled: (appName, enabled) =>
		baseCall("frappe_assistant_core.chat.api.settings.embed.set_embed_app_enabled", {
			app_name: appName,
			enabled: enabled ? 1 : 0,
		}),
};
