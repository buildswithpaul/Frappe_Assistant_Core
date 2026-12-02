import { __ } from "@/utils/i18n";

// AR relays a connected app's own confirmation as a single_select; it grants the action only when
// the answer is exactly the allow label it sent, so the strings sent back are always AR's own.
export const isAppConfirmation = (block) => block?.ar_kind === "app_confirmation";

/** The two answers AR sent (what a click sends) and the text each button shows. */
export function confirmationAnswers(block) {
	const options = block.options || [];
	const allow = block.allow_label || options[0] || "";
	const deny = block.deny_label || options[1] || "";
	// FAC's own wording is for display only, and only when AR sent no label.
	return {
		allow,
		deny,
		allowText: block.allow_label || options[0] || __("Allow once"),
		denyText: block.deny_label || options[1] || __("Don't allow"),
	};
}

/** The app asking: AR's name for it, else read from AR's English description, else null. */
export function confirmationApp(block) {
	if (block.app) return block.app;
	const match = /^(.+?) asks you to confirm/.exec(String(block.description ?? ""));
	return match ? match[1] : null;
}

/** Whether `answer` is the allow answer the card offered. */
export const wasAllowed = (block, answer) => answer !== null && answer !== undefined && answer === confirmationAnswers(block).allow;
