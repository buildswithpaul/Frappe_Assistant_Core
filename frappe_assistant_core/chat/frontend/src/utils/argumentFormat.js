/**
 * A prompt argument's format, as its description states it. MCP prompt arguments carry no schema,
 * so a hint such as "The repository (owner/repo)." is the only rule a server gives.
 */
import { __ } from "@/utils/i18n";

const SLASH_HINT = /\(\s*([A-Za-z_]+)\s*\/\s*([A-Za-z_]+)\s*\)/;
const SLASH_VALUE = /^[^/\s]+\/[^/\s]+$/;

/** "owner/repo" when the description asks for that form, else null. */
export function slashFormat(description) {
	const match = SLASH_HINT.exec(description || "");
	return match ? `${match[1]}/${match[2]}` : null;
}

/** Why a filled-in value breaks the form its description states, or null. Blank is `required`'s job. */
export function formatError(arg, value) {
	const text = typeof value === "string" ? value.trim() : "";
	const form = text && slashFormat(arg?.description);
	if (!form || SLASH_VALUE.test(text)) return null;
	return __("Use the form {0}", [form]);
}
