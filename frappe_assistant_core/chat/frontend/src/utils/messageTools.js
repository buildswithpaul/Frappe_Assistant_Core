/**
 * Message tools — tools that send a message to someone — and how their approval card reads them.
 *
 * AR pauses these like any write tool; the card shows the draft as a message instead of a
 * field table. Names are exact: AR never prefixes the managed FAC server's tools, so a BYO
 * server's `x_send_email` is not ours. A new channel adds one entry here.
 *
 * Each entry: `sendLabel` for the approve button, `previewArgs(input)` for
 * `get_message_preview` (the message too, so the server renders the email it will send), and `read(input)` → `{ to, cc, subject, body }` from the tool input
 * (`to`/`subject` null or empty when the server preview resolves them).
 */
import { htmlPreviewReport } from "./htmlPreview";

const list = (value) => (Array.isArray(value) ? value.filter(Boolean) : []);

export const MESSAGE_TOOLS = {
	reply_to_helpdesk_ticket: {
		sendLabel: "Send reply",
		previewArgs: (input) => ({ ticket: input.ticket, message: input.message }),
		read: (input) => ({ to: null, cc: list(input.cc), subject: null, body: input.message || "" }),
	},
	send_crm_email: {
		sendLabel: "Send email",
		previewArgs: (input) => ({ doctype: input.doctype, name: input.name, message: input.message }),
		read: (input) => ({
			to: list(input.recipients),
			cc: list(input.cc),
			subject: input.subject || "",
			body: input.message || "",
		}),
	},
	send_email: {
		sendLabel: "Send email",
		previewArgs: (input) => ({ message: input.message, report: input.report }),
		read: (input) => ({
			to: list(input.recipients),
			cc: list(input.cc),
			subject: input.subject || "",
			body: input.message || "",
		}),
	},
};

export function isMessageTool(name) {
	return Boolean(name) && Object.hasOwn(MESSAGE_TOOLS, name);
}

const isMarkup = (text) => /<[a-z][\s\S]*>/i.test(text);

// Link text can say anything; show the real address after it. DOMParser builds an inert document
// (no script runs, nothing loads), and the result is sanitised after this.
function revealLinks(html) {
	const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
	for (const link of doc.querySelectorAll("a[href]")) {
		const href = link.getAttribute("href");
		if (link.textContent.trim() !== href) link.after(` (${href})`);
	}
	return doc.body.innerHTML;
}

const FRAME_CSP = "default-src 'none'; style-src 'unsafe-inline'";

/** A server-rendered report as a page for a sandboxed frame: its own styling, nothing remote, no scripts. */
export function emailFrame(html) {
	return (
		'<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">' +
		`<meta http-equiv="Content-Security-Policy" content="${FRAME_CSP}"></head>` +
		`<body style="margin:0">${revealLinks(html)}</body></html>`
	);
}

// DOMPurify reports the parser's own wrappers as removed; they are not part of the email.
const DOCUMENT_WRAPPERS = new Set(["HTML", "HEAD", "BODY"]);

// Table layout that every generated email carries: leaving it out of the preview hides nothing the
// reader should know about. Anything else dropped, colours and sizes included, is still counted.
const LAYOUT_ATTRIBUTES = new Set(["align", "valign", "border", "cellpadding", "cellspacing"]);
const LAYOUT_STYLE = /^\s*(?:(?:border-collapse|text-align|vertical-align)\s*:\s*[a-z-]+\s*(?:;\s*|$))+$/i;

function isLayoutOnly({ name, value }) {
	return LAYOUT_ATTRIBUTES.has(name) || (name === "style" && LAYOUT_STYLE.test(value));
}

// Each dropped element once, plus attributes dropped from elements the preview kept.
function countDropped(removed) {
	const elements = new Set(
		removed
			.filter((entry) => entry.element && !DOCUMENT_WRAPPERS.has(entry.element.nodeName))
			.map((entry) => entry.element),
	);
	const attributes = removed.filter(
		(entry) => entry.attribute && !elements.has(entry.from) && !isLayoutOnly(entry.attribute),
	);
	return elements.size + attributes.length;
}

/**
 * Model-written body → `{ html, text, hiddenCount }` for the approval card: markup as `html`, through
 * htmlPreview's strict allowlist (formatting only: anything that could hide text, restyle the card
 * or fetch a URL is dropped), else plain `text` for the card to show as text. The email itself is
 * sent unchanged, so `hiddenCount` (elements and attributes dropped, table layout aside) lets the card say so.
 */
export function renderMessageBody(body) {
	const text = String(body || "");
	if (!isMarkup(text)) return { html: "", text, hiddenCount: 0 };
	const { html, removed } = htmlPreviewReport(revealLinks(text));
	return { html, text: "", hiddenCount: countDropped(removed) };
}
