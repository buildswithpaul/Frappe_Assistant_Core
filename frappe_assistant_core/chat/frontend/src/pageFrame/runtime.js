/**
 * Runs inside a personal page's sandboxed frame (pageFrameDoc.js), built as the classic script
 * public/js/fac_page_frame.js (vite.pageframe.config.js).
 *
 * The frame has an opaque origin, so this is the page's only way to data: each call goes to the
 * host page by postMessage, and the host serves it as the user (pageFrameHost.js). The host also
 * asks here for the page's rendered markup, for Download PDF, and for FACO's picture of the page,
 * which is drawn here and leaves the frame as image bytes only (capture.js).
 */
import { __ } from "@/utils/i18n";
import { act } from "@/utils/pageActions";
import { snapshotHtml } from "@/utils/pagePrint";
import { makeFrappeStandIn } from "@/utils/pageRuntime";
import { makePresenter, presentKey } from "@/utils/pagePresent";

import { capturePage, pageText } from "./capture";
import { guardLoadingElements, removeLoadingElements, removeWebRtc } from "./hardening";

// Before anything of the page's runs: this script loads in the head, ahead of the page's own.
removeWebRtc(window);
guardLoadingElements(window);

// A page wider than this prints on a landscape sheet, as in the chat panel.
const WIDE_PAGE_PX = 900;

// The chat or Desk page: this frame sits inside the outer frame, which sits in the host.
const host = window.parent.parent;
const post = (message) => host.postMessage({ fac_page: 1, ...message }, "*");
// First, before the page's markup has finished loading: the host knows this frame has a runtime.
post({ op: "hello" });

const pending = new Map();
let nextId = 0;

function bridgeCall(method, args, type, { quietRefusal = false } = {}) {
	const id = ++nextId;
	return new Promise((resolve, reject) => {
		pending.set(id, { resolve, reject });
		post({ op: "call", id, method, args, type, quiet_refusal: quietRefusal });
	});
}

function reportError(error) {
	post({ op: "error", message: String(error?.message || error || __("Unknown error")) });
}

const config = (() => {
	try {
		return JSON.parse(document.getElementById("fac-page-config")?.textContent || "{}");
	} catch {
		return {};
	}
})();

const frappe = makeFrappeStandIn(
	{ call: bridgeCall, user: config.user || "" },
	{
		onUnsupported: (name) => post({ op: "unsupported", name: String(name) }),
		onError: reportError,
		formatSettings: config.format_settings || {},
	},
);

// The page tools come from the same bundle, found when a tool is first called, as fac.chart and
// fac.report find it; without the bundle each tool says so.
const openRecord = (doctype, name) => post({ op: "open", doctype, name });
const PAGE_TOOLS = [
	"list",
	"canWrite",
	"hasRole",
	"updated",
	"editText",
	"editList",
	"periodPicker",
	"summary",
	"legend",
	"rows",
	"link",
	"stageCell",
	"rollUp",
];
let pageTools = null;

function pageTool(name) {
	return (...args) => {
		const bundle = window.fac_page_charts;
		if (!bundle?.makeBlocks) throw new Error(__("Page tools could not be loaded"));
		pageTools = pageTools || bundle.makeBlocks(frappe, { openRecord });
		return pageTools[name](...args);
	};
}

const fac = {
	chart(el, option) {
		const bundle = window.fac_page_charts;
		if (!bundle) throw new Error(__("Charts could not be loaded"));
		return bundle.chart(el, option);
	},
	report(name, filters) {
		const bundle = window.fac_page_charts;
		if (!bundle) throw new Error(__("Reports could not be loaded"));
		return bundle.report(frappe, name, filters);
	},
	...Object.fromEntries(PAGE_TOOLS.map((name) => [name, pageTool(name)])),
};

const root = () => document.querySelector(".fac-page-root") || document.body;

// The picture as image bytes, and the page's visible text with it, so FACO can check the page even
// when it can't read images or the picture fails. No fallback draws the page anywhere else.
async function capture({ id, scale, quality }) {
	const el = root();
	const text = pageText(el);
	try {
		const shot = await capturePage(el, { scale, quality });
		host.postMessage({ fac_page: 1, op: "capture_result", id, text, type: "image/jpeg", ...shot }, "*", [shot.buffer]);
	} catch (error) {
		post({ op: "capture_result", id, text, error: String(error?.message || error) });
	}
}

// Present mode, asked for by the host, which draws the controls: this frame switches its own
// sections and, while presenting, passes on the keys pressed inside it.
let presenter = null;
const forwardKey = (event) => {
	const key = presentKey(event);
	if (!key) return;
	event.preventDefault();
	post({ op: "present_key", key });
};

function present({ id, command, index }) {
	presenter = presenter || makePresenter(document);
	let state = null;
	if (command === "start") {
		state = presenter.start();
		document.addEventListener("keydown", forwardKey);
	} else if (command === "show") state = presenter.show(index);
	else if (command === "stop") {
		presenter.stop();
		document.removeEventListener("keydown", forwardKey);
	}
	post({ op: "present_result", id, state });
}

// Desk's theme, as the host passes it on when it changes; the kit's tokens follow it.
function setTheme({ theme }) {
	document.documentElement.setAttribute("data-theme", theme === "dark" ? "dark" : "light");
}

function snapshot({ id }) {
	const el = root();
	post({ op: "snapshot_result", id, html: snapshotHtml(el), wide: el.scrollWidth > WIDE_PAGE_PX });
}

function runStep({ id, step }) {
	post({ op: "act_result", id, ...act(root(), step) });
}

window.addEventListener("message", (event) => {
	if (event.source !== host) return;
	const data = event.data;
	if (!data || data.fac_page !== 1) return;
	if (data.op === "reply") {
		const call = pending.get(data.id);
		if (!call) return;
		pending.delete(data.id);
		if (data.ok) call.resolve(data.message);
		else {
			const error = new Error(String(data.error?.message || __("The request failed")));
			error.status = data.error?.status || 0;
			call.reject(error);
		}
	} else if (data.op === "snapshot") snapshot(data);
	else if (data.op === "act") runStep(data);
	else if (data.op === "text") post({ op: "text_result", id: data.id, text: pageText(root()) });
	else if (data.op === "capture") capture(data);
	else if (data.op === "present") present(data);
	else if (data.op === "theme") setTheme(data);
});

window.addEventListener("error", (event) => reportError(event.error || event.message));
window.addEventListener("unhandledrejection", (event) => reportError(event.reason));

// The frame grows with the page on Desk, which scrolls it; the chat panel scrolls inside it.
let lastHeight = 0;
new ResizeObserver(() => {
	const height = document.documentElement.scrollHeight;
	if (height !== lastHeight) post({ op: "height", height: (lastHeight = height) });
}).observe(document.documentElement);

window.__fac_page = {
	run(fn) {
		removeLoadingElements(document);
		// Elsewhere root_element is a shadow root; here it is the page's own element, given the one
		// lookup a shadow root has and an element lacks.
		const element = root();
		element.getElementById = (elementId) => element.querySelector(`#${CSS.escape(String(elementId))}`);
		try {
			fn(element, frappe, __, fac);
		} catch (error) {
			reportError(error);
		}
		post({ op: "ready" });
	},
};
