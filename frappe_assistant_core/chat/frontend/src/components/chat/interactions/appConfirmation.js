import { __ } from "@/utils/i18n";
import { reasonField } from "@/utils/toolNames";

// AR relays a connected app's own confirmation as a single_select; it grants the action only when
// the answer is exactly the allow label it sent, so the strings sent back are always AR's own.
export const isAppConfirmation = (block) => reasonField(block, "ar_kind") === "app_confirmation";

/** The two answers AR sent (what a click sends) and the text each button shows. */
export function confirmationAnswers(block) {
	const options = block.options || [];
	const allowLabel = reasonField(block, "allow_label");
	const denyLabel = reasonField(block, "deny_label");
	const allow = allowLabel || options[0] || "";
	const deny = denyLabel || options[1] || "";
	// FAC's own wording is for display only, and only when AR sent no label.
	return {
		allow,
		deny,
		allowText: allowLabel || options[0] || __("Allow once"),
		denyText: denyLabel || options[1] || __("Don't allow"),
	};
}

/** The app asking: AR's name for it, else read from AR's English description, else null. */
export function confirmationApp(block) {
	const app = reasonField(block, "app");
	if (app) return app;
	const match = /^(.+?) asks you to confirm/.exec(String(block.description ?? ""));
	return match ? match[1] : null;
}

/** Whether `answer` is the allow answer the card offered. */
export const wasAllowed = (block, answer) => answer !== null && answer !== undefined && answer === confirmationAnswers(block).allow;

// **text** on one line; a lone or unclosed ** stays as typed.
const BOLD = /\*\*([^*\n]+?)\*\*/g;

/** An app's message as `[{text, bold}]`: its **bold** runs, and everything else as plain text. */
export function boldParts(text) {
	const source = String(text ?? "");
	const parts = [];
	let at = 0;
	for (const match of source.matchAll(BOLD)) {
		if (match.index > at) parts.push({ text: source.slice(at, match.index), bold: false });
		parts.push({ text: match[1], bold: true });
		at = match.index + match[0].length;
	}
	if (at < source.length) parts.push({ text: source.slice(at), bold: false });
	return parts;
}
