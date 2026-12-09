/**
 * Runs a FAC Page's script in the chat panel, where Desk's `frappe` global does not exist.
 *
 * The stand-in offers the part of `frappe` a page needs to read and write data, through the
 * same-origin session the SPA already uses. Any other member a script reaches for is reported
 * as unsupported, so the panel can send the user to Desk instead of drawing a broken page.
 */
import { __ } from "@/utils/i18n";

import { isRefusal } from "./pageFetchTransport";
import { formatValue, strToUser } from "./pageFormat";
import { compilePageScript } from "./pageScript";

// A GET query string carries text only; Frappe parses JSON-encoded args back on the server.
const toQuery = (args = {}) =>
	Object.fromEntries(
		Object.entries(args).map(([key, value]) => [
			key,
			value !== null && typeof value === "object" ? JSON.stringify(value) : value,
		]),
	);

// What each stand-in has reported, so runPageScript can say what a script reached for while it ran.
const UNSUPPORTED = new WeakMap();

const pad = (n) => String(n).padStart(2, "0");

/** Today in the browser's time zone, as YYYY-MM-DD: Desk's frappe.datetime.get_today. */
export function today() {
	const now = new Date();
	return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

// Desk's frappe.utils.escape_html (frappe/public/js/frappe/utils/utils.js), character for character.
const ESCAPE_HTML = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;", "`": "&#x60;", "=": "&#x3D;" };

function escapeHtml(text) {
	if (text == null) return "";
	return String(text).replace(/[&<>"'`=]/g, (char) => ESCAPE_HTML[char] || char);
}

// Reading a member the target lacks reports it by path and gives undefined, as Desk would not.
function guard(target, path, report) {
	return new Proxy(target, {
		get(obj, key, receiver) {
			if (typeof key === "symbol" || key in obj) return Reflect.get(obj, key, receiver);
			report(path ? `${path}.${key}` : key);
			return undefined;
		},
	});
}

/** A failed call as FACO's page_errors reads it: the method, the HTTP status when the server answered, and the message. */
export function failedCallText(method, error) {
	const message = String(error?.userMessage || error?.message || __("The request failed"));
	const status = Number(error?.status) || 0;
	return status
		? __("{0} failed (HTTP {1}): {2}", [method, status, message])
		: __("{0} failed: {1}", [method, message]);
}

/**
 * The `frappe` a page script sees in the panel.
 *
 * @param {{baseCall: Function, getCall: Function, user: string}} api the SPA transport and session user
 * @param {{onUnsupported?: (name: string) => void, onError?: (error: Error, method: string) => void, formatSettings?: object}} options
 *   `onUnsupported` gets each unsupported member's path; `onError` gets a failed call the script passed no
 *   error callback for, with its method, which would otherwise leave part of the page silently empty.
 *   `formatSettings` is get_page's `format_settings`, so `frappe.format` and
 *   `frappe.datetime.str_to_user` show what Desk shows (pageFormat.js).
 *   A call made with `quiet_refusal: true` (fac.list) treats a refusal as its answer: onError never
 *   hears of it, and a personal page's host notes no page error for it.
 */
export function makeFrappeStandIn(api, { onUnsupported, onError, formatSettings = {} } = {}) {
	const unsupported = [];
	const report = (name) => {
		unsupported.push(name);
		onUnsupported?.(name);
	};

	function call(opts, args, callback) {
		const o = typeof opts === "string" ? { method: opts, args, callback } : opts || {};
		const quietRefusal = o.quiet_refusal === true;
		// A personal page's frame hands every call to its host, which decides how to send it, so it
		// passes the type the script asked for, or none.
		const type = o.type ? String(o.type).toUpperCase() : undefined;
		let request;
		if (api.call) request = api.call(o.method, o.args || {}, type, { quietRefusal });
		else
			request =
				String(o.type || "POST").toUpperCase() === "GET"
					? api.getCall(o.method, toQuery(o.args))
					: api.baseCall(o.method, o.args || {});
		const promise = request.then(
			(message) => {
				const r = { message };
				o.callback?.(r);
				return r;
			},
			(error) => {
				if (o.error) o.error(error);
				else if (!(quietRefusal && isRefusal(error))) onError?.(error, o.method);
				throw error;
			},
		);
		// The failure already went to the script's error callback or to onError, so it is never an
		// unhandled rejection, as with Desk's frappe.call; a script that awaits the call still sees it.
		promise.catch(() => {});
		return promise;
	}

	const message = (r) => r.message;
	const db = {
		get_list: (doctype, args = {}) =>
			call({
				method: "frappe.client.get_list",
				type: "GET",
				args: {
					doctype,
					fields: args.fields || ["name"],
					filters: args.filters,
					order_by: args.order_by,
					limit_start: args.limit_start,
					limit_page_length: "limit" in args ? args.limit : 20,
				},
			}).then(message),
		get_value: (doctype, filters, fieldname, callback) =>
			call({
				method: "frappe.client.get_value",
				type: "GET",
				args: { doctype, filters, fieldname },
				callback: callback && ((r) => callback(r.message)),
			}),
		get_doc: (doctype, name, filters) =>
			call({ method: "frappe.client.get", type: "GET", args: { doctype, name, filters } }).then(message),
		insert: (doc) => call({ method: "frappe.client.insert", args: { doc } }).then(message),
		set_value: (doctype, name, fieldname, value, callback) =>
			call({
				method: "frappe.client.set_value",
				args: { doctype, name, fieldname, value },
				callback: callback && ((r) => callback(r.message)),
			}),
		delete_doc: (doctype, name) => call({ method: "frappe.client.delete", args: { doctype, name } }).then(message),
	};

	const frappe = guard(
		{
			call,
			db: guard(db, "db", report),
			session: guard({ user: api.user }, "session", report),
			datetime: guard(
				{ get_today: today, str_to_user: (value) => strToUser(formatSettings, value) },
				"datetime",
				report,
			),
			utils: guard({ escape_html: escapeHtml }, "utils", report),
			format: (value, df, options, doc) => formatValue(formatSettings, value, df, options, doc),
		},
		"",
		report,
	);
	UNSUPPORTED.set(frappe, unsupported);
	return frappe;
}

/**
 * Run a page script against `rootElement`, as Desk's create_shadow_element does.
 *
 * @returns {{ok: boolean, unsupported?: string, error?: Error}} `unsupported` names the first
 *   Desk member the script reached for while it ran; `error` is what it threw.
 */
export function runPageScript(script, rootElement, standIn, fac = {}) {
	const seen = UNSUPPORTED.get(standIn) || [];
	const before = seen.length;
	let error = null;
	try {
		// An async script's later failures reach the page's unhandled-rejection reporting, as a
		// script's own unawaited calls already do.
		compilePageScript(script)(rootElement, standIn, __, fac);
	} catch (e) {
		error = e;
	}
	const result = { ok: !error };
	if (seen.length > before) result.unsupported = seen[before];
	if (error) result.error = error;
	return result;
}
