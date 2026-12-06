/**
 * The context a chat message carries: the FAC Page open beside the chat, while one is,
 * so the server can tell FACO about it and the other pages of its groups; otherwise the
 * composer's own context.
 */
export function messageContext(openPageName, context) {
	return openPageName ? { type: "fac_page", name: openPageName } : context;
}
