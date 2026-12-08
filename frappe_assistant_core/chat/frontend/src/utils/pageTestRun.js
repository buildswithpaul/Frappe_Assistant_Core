/**
 * Runs the agent's test steps against a FAC Page mounted off-screen in the real sandboxed frame,
 * as another user: the server serves the page and answers its calls under that user's permissions.
 */
import { __ } from "@/utils/i18n";
import { PAGE_API_CHECK, PAGE_READ_METHODS, createPageFrame } from "@/utils/pageFrameHost";

const API = "frappe_assistant_core.api.fac_page_test";
const PAGE_METHOD = `${API}.page`;
const READ_METHOD = `${API}.read`;
const WRITE_METHOD = `${API}.write`;

const READY_TIMEOUT_MS = 10000;
const IDLE_CAP_MS = 5000;
// The server tool gives up after 60 s: answer with what ran before that, not a timeout.
export const TOTAL_DEADLINE_MS = 50000;
const OFFSCREEN_STYLE = "position:fixed;left:-10000px;top:0;width:720px;height:900px;";

/**
 * The frame's transport for a test: reads and writes both go to the test endpoints, which refuse
 * what the tested user may not do. The caller sets `step` before each step (0 while loading).
 *
 * @param {(method: string, args: object) => Promise<any>} post sends a POST to a whitelisted method
 */
export function testTransport(post) {
	const transport = { step: 0 };
	const send = (endpoint, method, args) => post(endpoint, { token: transport.token, method, args, step: transport.step });
	transport.get = (method, args) =>
		send(PAGE_READ_METHODS.has(method) || method === PAGE_API_CHECK ? READ_METHOD : WRITE_METHOD, method, args);
	transport.post = (method, args) => send(WRITE_METHOD, method, args);
	return transport;
}

const EXPIRED = Symbol("expired");

// Resolves with `promise`'s value, or with `fallback` once `ms` has passed.
function within(promise, ms, fallback) {
	let timer;
	const timeout = new Promise((resolve) => {
		timer = setTimeout(() => resolve(fallback), Math.max(ms, 0));
	});
	return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * @param {object} options
 * @param {string} options.token the test run's token
 * @param {string} options.user the user to test as
 * @param {{action: string, selector?: string, text?: string}[]} options.steps
 * @param {(method: string, args: object) => Promise<any>} options.post
 * @param {string} options.kitCss
 * @param {number} [options.deadlineMs] the whole run's time limit
 */
export async function runPageTest({
	token,
	user,
	steps,
	post,
	createFrame = createPageFrame,
	kitCss,
	deadlineMs = TOTAL_DEADLINE_MS,
}) {
	const started = Date.now();
	const remaining = () => deadlineMs - (Date.now() - started);
	let cutShort = false;
	// An await bounded by the time left; `fallback` also stands in when the time is gone.
	const bounded = async (promise, fallback, capMs = Infinity) => {
		const value = await within(promise, Math.min(capMs, remaining()), EXPIRED);
		if (value !== EXPIRED) return value;
		if (remaining() <= 0) cutShort = true;
		return fallback;
	};

	const page = await post(PAGE_METHOD, { token });
	const transport = testTransport(post);
	transport.token = token;

	const loadEntry = { errors: [] };
	let entry = loadEntry;
	let signalReady;
	const ready = new Promise((resolve) => {
		signalReady = resolve;
	});
	const frame = createFrame({
		page,
		kitCss,
		user,
		pageName: "",
		transport,
		askUser: async () => "once",
		onError: (message) => entry.errors.push(message),
		onUnsupported: (name) => (entry.unsupported ||= []).push(name),
		onReady: () => signalReady(true),
	});
	frame.element.style.cssText = OFFSCREEN_STYLE;
	document.body.append(frame.element);

	try {
		const isReady = await bounded(ready, false, READY_TIMEOUT_MS);
		if (!isReady) loadEntry.errors.push(__("The page did not finish loading."));
		const readText = (fallback = "") => bounded(frame.text().catch(() => fallback), fallback);
		// A script that awaits at its top level is ready at its first await; what it reads and
		// throws after that is still the load's.
		if (isReady) await bounded(frame.whenIdle(), undefined, IDLE_CAP_MS);
		let previous = isReady ? await readText() : "";
		const loadText = previous;
		// Built at the end, so a name reported after the load text was read is still in it.
		const buildLoad = () => ({
			errors: loadEntry.errors,
			page_text: loadText,
			...(loadEntry.unsupported && { unsupported: loadEntry.unsupported }),
		});
		if (!isReady) return { load: buildLoad(), steps: [] };

		const results = [];
		for (const [index, step] of steps.entries()) {
			const base = { step: index + 1, action: step.action, selector: step.selector };
			if (remaining() <= 0) {
				cutShort = true;
				results.push({ ...base, skipped: true });
				continue;
			}
			transport.step = index + 1;
			entry = { errors: [] };
			const lost = { found: false, error: __("The step did not finish in time.") };
			const outcome = await bounded(
				frame.act(step).catch((error) => ({ found: false, error: error.message })),
				lost,
			);
			await bounded(frame.whenIdle(), undefined, IDLE_CAP_MS);
			const text = await readText(previous);
			const result = {
				...base,
				// The step's own match text, echoed; the page's text is page_text.
				...(step.text !== undefined && { text: step.text }),
				...outcome,
				errors: entry.errors,
				page_text: text,
				text_changed: text !== previous,
			};
			if (entry.unsupported) result.unsupported = entry.unsupported;
			previous = text;
			results.push(result);
		}
		const result = { load: buildLoad(), steps: results };
		if (cutShort) result.note = __("Stopped at the 50 s time limit; later steps did not run.");
		return result;
	} finally {
		frame.dispose();
		frame.element.remove();
	}
}
