/**
 * The host side of a personal page's frame (pageFrameDoc.js), shared by the chat panel and, built
 * as public/js/fac_page_frame_host.js, the fac-pages Desk page.
 *
 * The page's script has no login of its own; every call it makes arrives here as a message, and
 * only messages from that page's own frame are read. Only the reads in PAGE_READ_METHODS run
 * without asking, and always over HTTP GET. Frappe rolls the database back at the end of a GET
 * request (frappe/app.py after_request commits only for POST, PUT and DELETE), but that stops
 * database writes, not side effects such as a queued job, an email or an outbound request. So no
 * other method, whatever its name or HTTP method, runs until the user allows it, and what they are
 * shown is exactly what is then sent.
 */
import { __ } from "@/utils/i18n";

import { isRefusal } from "./pageFetchTransport";
import { PAGE_FRAME_SANDBOX, makeNonce, pageFrameSrcdoc } from "./pageFrameDoc";
import { isRecordTarget, recordRoute } from "./pageRecordLink";
import { readAllowed, writeAllowed } from "./pageManifest";
import { failedCallText } from "./pageRuntime";
import {
	DOC_REPLACING_WRITES,
	RECORD_WRITES,
	describePageRequest,
	fitsCurrentDoc,
	isMethodName,
	isPlainObject,
	asFieldUpdate,
	mayTrustForPage,
	mergeWithCurrent,
	normalisePayload,
	refusal,
} from "./pageRequestPrompt";

export { describePageRequest } from "./pageRequestPrompt";
export { fetchTransport, queryArgs } from "./pageFetchTransport";

// The reads a page runs without asking: Frappe's own read endpoints, which check the user's
// permission. The chat's stand-in frappe uses get_list, get_value and get. query_report.run runs a
// report's own code and getdoc a controller's onload; both are what the user can already run from
// Desk, and GET rolls back any database write they make. report_access answers only whether the
// user may run each report, has_permission whether they may read or change a record, and my_roles
// only the viewer's own roles.
export const PAGE_READ_METHODS = new Set([
	"frappe.client.get",
	"frappe.client.get_list",
	"frappe.client.get_count",
	"frappe.client.get_value",
	"frappe.client.get_single_value",
	"frappe.desk.reportview.get",
	"frappe.desk.reportview.get_count",
	"frappe.desk.query_report.run",
	"frappe.desk.form.load.getdoc",
	"frappe_assistant_core.api.fac_page.report_access",
	"frappe.client.has_permission",
	"frappe_assistant_core.api.fac_page.my_roles",
]);

// Per page, in memory only: the content the answers below were given for, the methods the user
// allowed for it, and the methods they refused. A new version of the page starts afresh.
const pageStates = new Map();

function pageState(pageName, content) {
	const state = pageStates.get(pageName);
	if (state && state.content === content) return state;
	const fresh = { content, trusted: new Set(), denied: new Set(), denials: 0 };
	if (pageName) pageStates.set(pageName, fresh);
	return fresh;
}

// At most this many calls wait for the user at once; the rest are refused, so a page cannot bury
// one change in a run of harmless questions. Reads run this many at a time.
const MAX_WAITING_ASKS = 5;
const MAX_READS_AT_ONCE = 8;
const MAX_QUEUED_READS = 200;
// After this many refusals on one version of a page, it may only read.
const MAX_DENIALS = 3;
// Answers whether a dotless name is a Server Script API method the site has not remapped.
export const PAGE_API_CHECK = "frappe_assistant_core.api.fac_page.is_page_api_method";

const MAX_ARGS_BYTES = 1024 * 1024;
const MAX_ERRORS = 20;
const MAX_TEXT = 500;
const MAX_SNAPSHOT_BYTES = 5 * 1024 * 1024;
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_PAGE_TEXT = 8000;
const MAX_DIMENSION = 20000;
// The page's own size, which a picture of a tall page reports beside its smaller one.
const MAX_PAGE_DIMENSION = 1000000;
const RESULT_TIMEOUT_MS = 15000;
// How long Present waits for the frame; an older runtime never answers.
const PRESENT_TIMEOUT_MS = 3000;
// The presenting keys the frame may pass on, and the most sections a presented page may report.
const PRESENT_KEYS = new Set(["next", "prev", "first", "last", "exit"]);
const MAX_PRESENT_SECTIONS = 200;
const MAX_PRESENT_TITLE = 120;
// A print or a picture waits for the script to run and its calls to come back, this long at most,
// then this long with nothing in flight, so the figures it fetched are drawn.
const IDLE_TIMEOUT_MS = 8000;
const IDLE_QUIET_MS = 300;
// The frame runtime says hello as it loads, ahead of the page's own load; a frame that has loaded
// and still not said it this long after has no runtime, and nothing on it will ever answer.
const START_GRACE_MS = 1500;
// The fewest milliseconds between two records the page opens.
const OPEN_INTERVAL_MS = 1000;

/**
 * A call message from the frame as {id, method, args, type, quietRefusal}, or null when it is
 * malformed. quietRefusal (fac.list) only says a refusal is the page's answer, not an error to note.
 */
export function readCall(data) {
	if (!Number.isInteger(data.id) || data.id < 1) return null;
	// A plain dotted path only: no "/", "?", "%" or "..", which could reach another endpoint.
	if (!isMethodName(data.method)) return null;
	const args = data.args === undefined ? {} : data.args;
	if (!isPlainObject(args)) return null;
	let size;
	try {
		size = JSON.stringify(args).length;
	} catch {
		return null;
	}
	if (size > MAX_ARGS_BYTES) return null;
	if (data.type !== undefined && data.type !== "GET" && data.type !== "POST") return null;
	return { id: data.id, method: data.method, args, type: data.type, quietRefusal: data.quiet_refusal === true };
}

// A JPEG from the frame: an ArrayBuffer of a sensible size that starts as a JPEG does.
function isJpeg(buffer) {
	if (!(buffer instanceof ArrayBuffer) || buffer.byteLength < 4 || buffer.byteLength > MAX_IMAGE_BYTES) return false;
	const head = new Uint8Array(buffer, 0, 3);
	return head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
}

const dimension = (value, max = MAX_DIMENSION) => Math.min(Math.max(Math.round(Number(value) || 0), 0), max);

// A method that refuses GET answers 403 (frappe.handler.is_valid_http_method) or 405.
const refusedGet = (error) => error?.status === 403 || error?.status === 405;

const errorReply = (error) => ({
	message: String(error?.userMessage || error?.message || __("The request failed")).slice(0, MAX_TEXT),
	status: Number(error?.status) || 0,
});

/**
 * Build a personal page's frame and serve its bridge.
 *
 * @param {object} options
 * @param {{title?: string, html?: string, style?: string, script?: string, format_settings?: object}} options.page
 *   get_page's response
 * @param {string} options.kitCss the mockup kit
 * @param {string} options.user the session user
 * @param {string} [options.origin] the site origin; the window's own by default
 * @param {string} [options.version] the build version, so a rebuilt bundle is refetched
 * @param {{get: (method: string, args: object) => Promise, post: (method: string, args: object) => Promise}} options.transport
 *   sends a call as the user and resolves with its message
 * @param {string} options.pageName the FAC Page record name, which "Allow for this page" is scoped to
 * @param {(request: object) => Promise<"once"|"page"|false>} options.askUser asks the user to allow
 *   a call (describePageRequest's request); "page" allows that method for this version of the page
 * @param {(message: string) => void} [options.onError] a script error or a failed call
 * @param {(name: string) => void} [options.onUnsupported] a Desk member the script reached for
 * @param {(height: number) => void} [options.onHeight] the page's height, as it changes
 * @param {() => void} [options.onReady] the script has run
 * @param {"dark"|"light"} [options.theme] Desk's theme when the frame is built; setTheme follows a change
 * @returns {{element: HTMLIFrameElement, errors: string[], snapshot: Function, dispose: Function}}
 */
// A presented page's state as the frame reports it: null after stop, undefined when malformed.
function presentState(state) {
	if (state === null) return null;
	const { index, count, titles } = isPlainObject(state) ? state : {};
	const valid =
		Number.isInteger(count) &&
		count >= 1 &&
		count <= MAX_PRESENT_SECTIONS &&
		Number.isInteger(index) &&
		index >= 0 &&
		index < count &&
		Array.isArray(titles) &&
		titles.length <= count &&
		titles.every((title) => typeof title === "string");
	return valid ? { index, count, titles: titles.map((title) => title.slice(0, MAX_PRESENT_TITLE)) } : undefined;
}

// A test step's result as the frame reports it, or undefined when malformed.
function actResult(data) {
	const { found, hidden, error } = data;
	const valid =
		typeof found === "boolean" &&
		(hidden === undefined || hidden === true) &&
		(error === undefined || typeof error === "string");
	if (!valid) return undefined;
	const result = { found };
	if (hidden) result.hidden = true;
	if (error !== undefined) result.error = error.slice(0, MAX_TEXT);
	return result;
}

export function createPageFrame({
	page,
	kitCss,
	user,
	origin = window.location.origin,
	version = "",
	pageName = "",
	transport,
	askUser,
	onError,
	onUnsupported,
	onHeight,
	onReady,
	onPresentKey,
	theme,
}) {
	const element = document.createElement("iframe");
	element.setAttribute("sandbox", PAGE_FRAME_SANDBOX);
	element.setAttribute("referrerpolicy", "no-referrer");
	element.setAttribute("title", page.title || __("Page"));
	element.className = "fac-page-sandbox";
	element.srcdoc = pageFrameSrcdoc({
		html: page.html,
		style: page.style,
		script: page.script,
		kitCss,
		user,
		formatSettings: page.format_settings,
		origin,
		nonce: makeNonce(),
		version,
		theme,
	});

	const initialTheme = theme === "dark" ? "dark" : "light";
	let currentTheme = initialTheme;
	const errors = [];
	const results = new Map();
	let nextId = 0;
	let disposed = false;
	let ready = false;
	// The runtime is a separate /assets file: a 404 or a dropped request leaves the page's markup on
	// screen with nothing running it. Then a picture or a print says so at once instead of timing out.
	let started = false;
	let startFailure = null;
	let startTimer = null;
	let inFlight = 0;
	const idleWaiters = new Set();

	function checkIdle() {
		if (!ready || inFlight > 0) return;
		for (const waiter of idleWaiters) waiter.arm();
	}

	/** Resolves once the script has run and no call has been in flight for a moment, or on timeout. */
	function whenIdle() {
		return new Promise((resolve) => {
			if (startFailure) return resolve();
			let quiet = null;
			const waiter = {
				arm() {
					clearTimeout(quiet);
					quiet = setTimeout(() => {
						if (ready && inFlight === 0) finish();
					}, IDLE_QUIET_MS);
				},
			};
			const cap = setTimeout(() => finish(), IDLE_TIMEOUT_MS);
			function finish() {
				clearTimeout(quiet);
				clearTimeout(cap);
				idleWaiters.delete(waiter);
				resolve();
			}
			idleWaiters.add(waiter);
			checkIdle();
		});
	}

	// The page's own window: the outer frame's one child. Anything else posting here is ignored.
	const pageWindow = () => element.contentWindow?.frames?.[0] || null;
	const toPage = (message) => {
		const target = pageWindow();
		// An opaque origin can only be addressed as "*"; the target is this page's frame itself.
		if (target && !disposed) target.postMessage({ fac_page: 1, ...message }, "*");
	};

	function noteError(message) {
		const text = String(message || "").slice(0, MAX_TEXT);
		if (errors.length < MAX_ERRORS) errors.push(text);
		onError?.(text);
	}

	const state = pageState(pageName, JSON.stringify([page.html || "", page.style || "", page.script || ""]));
	// The manifest an admin approved at install; a page without one is asked about as before.
	const manifest = isPlainObject(page.manifest) ? page.manifest : null;
	let waitingAsks = 0;

	// One question per method at a time, so a second call waits for the first answer.
	const asking = new Map();

	const denied = () => Object.assign(new Error(__("The user did not allow this.")), { status: 403 });

	// The document as it is now, read as the user, so a save or submit can show what it changes. A
	// failed read refuses the write.
	async function currentDoc(doc) {
		try {
			const current = await transport.get("frappe.client.get", { doctype: doc.doctype, name: doc.name });
			if (isPlainObject(current)) return current;
		} catch {
			// refused below
		}
		throw refusal();
	}

	// Whether the site says this name is a Server Script API method; anything else is never trusted.
	async function siteAllowsTrust(method) {
		if (!mayTrustForPage(method)) return false;
		try {
			return (await transport.get(PAGE_API_CHECK, { method })) === true;
		} catch {
			return false;
		}
	}

	// The exact call a write becomes: a save or submit is merged with the record as it stands, and a
	// save of top-level fields becomes a set_value of exactly those fields. {done} when nothing changes.
	async function resolveCall(method, payload) {
		if (!DOC_REPLACING_WRITES.has(method)) return { call: { method, payload }, current: null };
		const current = await currentDoc(payload.doc);
		if (!fitsCurrentDoc(method, payload.doc, current)) throw refusal();
		const merged = mergeWithCurrent(payload, current);
		const update = method === "frappe.client.save" ? asFieldUpdate(merged, current) : null;
		if (update && !Object.keys(update.fieldname).length) return { done: current };
		const call = update ? { method: "frappe.client.set_value", payload: update } : { method, payload: merged };
		return { call, current };
	}

	// A page with a manifest is never asked about: what it declared runs, anything else is refused.
	async function serveDeclared(method, copy) {
		if (PAGE_READ_METHODS.has(method)) {
			if (!readAllowed(manifest, method, copy)) throw refusal();
			return read(method, copy);
		}
		const normalised = normalisePayload(method, copy);
		if (!normalised) throw refusal();
		const resolved = await resolveCall(method, normalised);
		if (resolved.done) return resolved.done;
		const { call, current } = resolved;
		// A submit sends the whole record, so it may change no field on the way: the manifest scopes
		// fields only through set_value and insert.
		if (call.method === "frappe.client.submit") {
			const changes = asFieldUpdate(call.payload, current);
			if (!changes || Object.keys(changes.fieldname).length) throw refusal();
		}
		if (!writeAllowed(manifest, call.method, call.payload)) throw refusal();
		return transport.post(call.method, call.payload);
	}

	// Resolves with the exact call to send once the user allows it: {method, payload}, or {done}
	// when there is nothing to send.
	async function approve(method, payload) {
		if (state.denied.has(method) || state.denials >= MAX_DENIALS) throw denied();
		if (waitingAsks >= MAX_WAITING_ASKS) {
			throw Object.assign(new Error(__("Too many requests are waiting for the user.")), { status: 429 });
		}
		waitingAsks++;
		const earlier = asking.get(method);
		const turn = (async () => {
			await earlier?.catch(() => {});
			if (state.denied.has(method) || state.denials >= MAX_DENIALS) throw denied();
			const resolved = await resolveCall(method, payload);
			if (resolved.done) return resolved;
			const { call, current } = resolved;
			if (state.trusted.has(method)) return call;
			const request = describePageRequest(call.method, call.payload, current, await siteAllowsTrust(method));
			const answer = await askUser(request);
			if (!answer) {
				state.denied.add(method);
				state.denials++;
				throw denied();
			}
			if (answer === "page" && request.trustable) state.trusted.add(method);
			return call;
		})();
		asking.set(method, turn);
		try {
			return await turn;
		} finally {
			waitingAsks--;
			if (asking.get(method) === turn) asking.delete(method);
		}
	}

	let readsRunning = 0;
	const readQueue = [];
	async function read(method, payload) {
		if (readsRunning >= MAX_READS_AT_ONCE) {
			if (readQueue.length >= MAX_QUEUED_READS) {
				throw Object.assign(new Error(__("Too many reads are waiting.")), { status: 429 });
			}
			await new Promise((resolve) => readQueue.push(resolve));
		}
		readsRunning++;
		try {
			return await transport.get(method, payload);
		} finally {
			readsRunning--;
			readQueue.shift()?.();
		}
	}

	async function serve({ method, args, type }) {
		// A private copy, read the way Frappe will read it: the payload the user is shown is the
		// payload sent, whatever the page does next.
		const copy = JSON.parse(JSON.stringify(args));
		if (manifest) return serveDeclared(method, copy);
		if (PAGE_READ_METHODS.has(method)) return read(method, copy);
		const normalised = normalisePayload(method, copy);
		if (!normalised) throw refusal();
		const call = await approve(method, normalised);
		if (call.done) return call.done;
		if (call.method !== method) return transport.post(call.method, call.payload);
		const { payload } = call;
		if (RECORD_WRITES.has(method) || type === "POST") return transport.post(method, payload);
		if (type === "GET") return transport.get(method, payload);
		try {
			return await transport.get(method, payload);
		} catch (error) {
			// Allowed already; a method Frappe takes only as POST is sent so, with the same payload.
			if (refusedGet(error)) return transport.post(method, payload);
			throw error;
		}
	}

	async function onCall(call) {
		inFlight++;
		try {
			const message = await serve(call);
			toPage({ op: "reply", id: call.id, ok: true, message: message === undefined ? null : message });
		} catch (error) {
			const reply = errorReply(error);
			if (!(call.quietRefusal && isRefusal(reply))) noteError(failedCallText(call.method, reply));
			toPage({ op: "reply", id: call.id, ok: false, error: reply });
		} finally {
			inFlight--;
			checkIdle();
		}
	}

	function settle(id, value) {
		const pending = results.get(id);
		if (!pending) return;
		results.delete(id);
		clearTimeout(pending.timer);
		if (value instanceof Error) pending.reject(value);
		else pending.resolve(value);
	}

	// The page's frame cannot open tabs; this opens one record of this site, and only for a click in
	// the page: the click gives transient activation and focuses the page's frame in this document.
	// Activation from typing in the chat leaves focus here, and one click opens one tab, so a page
	// script that asks in a loop opens at most one a second.
	let lastOpen = -Infinity;
	function openRecord(data) {
		if (!isRecordTarget(data.doctype, data.name)) return;
		if (navigator.userActivation?.isActive === false) return;
		// The frame's own root: the document, or a shadow root, whose activeElement is the frame.
		if (element.getRootNode().activeElement !== element) return;
		const now = Date.now();
		if (now - lastOpen < OPEN_INTERVAL_MS) return;
		lastOpen = now;
		window.open(recordRoute(data.doctype, data.name), "_blank", "noopener");
	}

	function onMessage(event) {
		const source = pageWindow();
		if (!source || event.source !== source) return;
		const data = event.data;
		if (!isPlainObject(data) || data.fac_page !== 1) return;
		switch (data.op) {
			case "call": {
				const call = readCall(data);
				if (call) onCall(call);
				else if (Number.isInteger(data.id)) {
					toPage({ op: "reply", id: data.id, ok: false, error: { message: __("This request is not allowed."), status: 0 } });
				}
				return;
			}
			case "open":
				return openRecord(data);
			case "error":
				if (typeof data.message === "string") noteError(data.message);
				return;
			case "unsupported":
				if (typeof data.name === "string") onUnsupported?.(data.name.slice(0, 100));
				return;
			case "height":
				if (Number.isFinite(data.height) && data.height >= 0) onHeight?.(Math.min(data.height, 100000));
				return;
			case "hello":
				started = true;
				startFailure = null;
				clearTimeout(startTimer);
				return;
			case "ready":
				started = true;
				ready = true;
				// A change sent before the page could hear it is sent again.
				if (currentTheme !== initialTheme) toPage({ op: "theme", theme: currentTheme });
				checkIdle();
				onReady?.();
				return;
			case "capture_result": {
				const text = typeof data.text === "string" ? data.text.slice(0, MAX_PAGE_TEXT) : "";
				if (typeof data.error === "string") {
					return settle(
						data.id,
						Object.assign(new Error(__("This browser can't capture the page.")), {
							text,
							detail: data.error.slice(0, MAX_TEXT),
						}),
					);
				}
				if (!isJpeg(data.buffer) || data.type !== "image/jpeg") {
					return settle(data.id, Object.assign(new Error(__("The page sent no picture.")), { text }));
				}
				return settle(data.id, {
					blob: new Blob([data.buffer], { type: "image/jpeg" }),
					width: dimension(data.width),
					height: dimension(data.height),
					page_width: dimension(data.page_width, MAX_PAGE_DIMENSION),
					page_height: dimension(data.page_height, MAX_PAGE_DIMENSION),
					text,
				});
			}
			case "snapshot_result": {
				const ok = typeof data.html === "string" && data.html.length <= MAX_SNAPSHOT_BYTES;
				if (!ok) return settle(data.id, new Error(__("The page sent nothing to print.")));
				return settle(data.id, { html: data.html, wide: data.wide === true });
			}
			case "present_result": {
				const state = presentState(data.state);
				if (state === undefined) return settle(data.id, new Error(__("This page could not be presented.")));
				return settle(data.id, state);
			}
			case "act_result": {
				const result = actResult(data);
				if (!result) return settle(data.id, new Error(__("The page sent a malformed step result.")));
				return settle(data.id, result);
			}
			case "text_result":
				return settle(data.id, typeof data.text === "string" ? data.text.slice(0, MAX_PAGE_TEXT) : "");
			case "present_key":
				if (PRESENT_KEYS.has(data.key)) onPresentKey?.(data.key);
				return;
			default:
		}
	}

	function request(op, extra = {}, timeoutMs = RESULT_TIMEOUT_MS) {
		if (startFailure) return Promise.reject(startFailure);
		const id = ++nextId;
		return new Promise((resolve, reject) => {
			const timer = setTimeout(() => {
				results.delete(id);
				reject(new Error(__("The page did not answer.")));
			}, timeoutMs);
			results.set(id, { resolve, reject, timer });
			toPage({ op, id, ...extra });
		});
	}

	window.addEventListener("message", onMessage);
	element.addEventListener("load", () => {
		if (started || disposed) return;
		clearTimeout(startTimer);
		startTimer = setTimeout(() => {
			if (started || disposed) return;
			startFailure = new Error(__("This page could not start: its script did not load. Reopen it, or open it in Desk."));
			noteError(startFailure.message);
		}, START_GRACE_MS);
	});

	return {
		element,
		errors,
		/**
		 * FACO's picture, drawn inside the frame: {blob, width, height, text}. Rejects with an error
		 * carrying `text`, the page's visible text, when the frame cannot draw it.
		 */
		capture: async ({ scale = 1, quality = 80 } = {}) => {
			await whenIdle();
			return request("capture", { scale, quality });
		},
		whenIdle,
		/** Runs one test step in the page: {found, hidden?, error?}. Does not wait for idle. */
		act: (step) => request("act", { step }),
		/** The page's visible text, at most MAX_PAGE_TEXT characters. */
		text: () => request("text"),
		/** Present mode, run inside the frame: "start", "show" with an index, or "stop". */
		present: (command, index) => request("present", { command, index }, PRESENT_TIMEOUT_MS),
		/** Desk's theme changed: the page switches without reloading. */
		setTheme(next) {
			currentTheme = next === "dark" ? "dark" : "light";
			toPage({ op: "theme", theme: currentTheme });
		},
		/** The page's rendered markup, for Download PDF: {html, wide}. */
		snapshot: async () => {
			await whenIdle();
			return request("snapshot");
		},
		dispose() {
			disposed = true;
			clearTimeout(startTimer);
			window.removeEventListener("message", onMessage);
			for (const id of [...results.keys()]) settle(id, new Error(__("The page was closed.")));
		},
	};
}
