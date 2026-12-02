import DOMPurify from "dompurify";

// An approval card previews the HTML a tool is about to send: it may be read, never run, restyle
// the page, load remote content or ask for input. DOMPurify drops on* attributes by default.
const PREVIEW_CONFIG = {
	FORBID_TAGS: [
		"style", "script", "iframe", "object", "embed", "form", "input", "button",
		"textarea", "select", "img", "link", "meta", "svg", "math",
	],
	FORBID_ATTR: ["style"],
};

/** Sanitized HTML for previewing tool-supplied markup inside an approval card. */
export function htmlPreview(html) {
	return DOMPurify.sanitize(html || "", PREVIEW_CONFIG);
}
