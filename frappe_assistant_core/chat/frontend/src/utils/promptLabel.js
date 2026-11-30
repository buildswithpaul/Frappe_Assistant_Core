// AR prefixes server prompt names ("GitHub:review-pr") and keeps the server's own
// name in original_name; the MCP title is optional. `name` stays the key for matching.
export function promptLabel(t) {
	return t?.title || t?.original_name || t?.name || "";
}
