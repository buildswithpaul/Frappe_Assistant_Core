import DOMPurify from "dompurify";

// An approval card previews the HTML a tool is about to send: it may be read, never run, restyle
// the page, load remote content or ask for input. DOMPurify drops on* attributes by default.
const PREVIEW_CONFIG = {
	ALLOWED_TAGS: [
		"p", "br", "hr", "b", "strong", "i", "em", "u", "s", "strike", "del", "ins", "sub", "sup",
		"small", "mark", "code", "pre", "blockquote", "ul", "ol", "li", "dl", "dt", "dd",
		"h1", "h2", "h3", "h4", "h5", "h6", "table", "thead", "tbody", "tfoot", "tr", "th", "td",
		"caption", "a", "span", "div",
	],
	ALLOWED_ATTR: ["href", "colspan", "rowspan"],
	ALLOW_DATA_ATTR: false,
	ALLOW_ARIA_ATTR: false,
	// Defence in depth: the allowlist above already excludes these.
	FORBID_TAGS: [
		"style", "script", "iframe", "object", "embed", "form", "input", "button",
		"textarea", "select", "img", "link", "meta", "svg", "math",
	],
	FORBID_ATTR: ["style", "background", "poster", "srcset", "class", "id", "src"],
};

// A link in a preview opens in a new tab and never hands that page this one (window.opener).
function openLinkSafely(node) {
	if (node.tagName !== "A" || !node.hasAttribute("href")) return;
	node.setAttribute("target", "_blank");
	node.setAttribute("rel", "noopener noreferrer");
}

/**
 * Sanitized HTML for previewing tool-supplied markup inside an approval card. The link hook is
 * installed for this call only: DOMPurify is shared, and every other caller keeps its own links.
 */
export function htmlPreview(html) {
	DOMPurify.addHook("afterSanitizeAttributes", openLinkSafely);
	try {
		return DOMPurify.sanitize(html || "", PREVIEW_CONFIG);
	} finally {
		DOMPurify.removeHook("afterSanitizeAttributes", openLinkSafely);
	}
}

/**
 * htmlPreview, plus what that same call dropped (DOMPurify's removal log), so a card can say that
 * part of what will be sent is not shown.
 */
export function htmlPreviewReport(html) {
	const clean = htmlPreview(html);
	return { html: clean, removed: [...DOMPurify.removed] };
}
