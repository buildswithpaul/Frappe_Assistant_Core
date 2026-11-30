// An MCP tool declares `execution.taskSupport` as "forbidden" (the default),
// "optional" or "required". Either of the last two means the server can run it
// as a background task instead of holding the chat open.
const BACKGROUND_SUPPORT = ["optional", "required"];

export function isBackgroundTool(detail) {
	return BACKGROUND_SUPPORT.includes(detail?.execution?.taskSupport);
}
