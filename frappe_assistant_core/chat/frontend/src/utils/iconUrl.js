/** An app's icon URL if it is an absolute https URL with a host, else null (never http:, data: or relative). */
export function httpsIconUrl(value) {
	if (typeof value !== "string") return null;
	try {
		const url = new URL(value);
		return url.protocol === "https:" && url.host ? value : null;
	} catch {
		return null;
	}
}
