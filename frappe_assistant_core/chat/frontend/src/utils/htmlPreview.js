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

/** Sanitized HTML for previewing tool-supplied markup inside an approval card. */
export function htmlPreview(html) {
	return DOMPurify.sanitize(html || "", PREVIEW_CONFIG);
}

/**
 * htmlPreview, plus what that same call dropped (DOMPurify's removal log), so a card can say that
 * part of what will be sent is not shown.
 */
export function htmlPreviewReport(html) {
	const clean = htmlPreview(html);
	return { html: clean, removed: [...DOMPurify.removed] };
}
