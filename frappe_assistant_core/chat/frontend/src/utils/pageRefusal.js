import { MSG_GENERIC } from "@/api/_core";

/**
 * Why the server refused to show a page, or "" when it gave no reason of its own.
 *
 * get_page refuses with a PermissionError that names the reason, such as a marketplace page whose
 * pack was blocked or whose content changed; the API client puts that message on userMessage.
 */
export function refusalReason(error) {
	if (error?.status !== 403) return "";
	const message = String(error.userMessage || "").trim();
	return message && message !== MSG_GENERIC ? message : "";
}
