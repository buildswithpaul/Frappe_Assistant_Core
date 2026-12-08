// A page script runs as the body of a function of root_element, frappe, __ and fac. Models often
// write `await` at its top level, which only an async function's body allows, so such a script
// runs as one. Any other script runs exactly as before, its errors reported as before.
// From source text, not an `async function` literal: the build lowers async functions into
// generators for its target, and a generator's constructor rejects `await`.
// Null where eval is refused: a personal page's frame bundles this module under a CSP without
// 'unsafe-eval', and a throw here would stop the frame runtime before it starts.
const AsyncFunction = (() => {
	try {
		return new Function("return Object.getPrototypeOf(async function () {}).constructor")();
	} catch {
		return null;
	}
})();
export const PAGE_SCRIPT_PARAMS = ["root_element", "frappe", "__", "fac"];

/** Whether `script` parses only as an async function body. False wherever eval is refused. */
export function awaitsAtTopLevel(script) {
	try {
		new Function(...PAGE_SCRIPT_PARAMS, script || "");
		return false;
	} catch (error) {
		if (!(error instanceof SyntaxError)) return false;
		try {
			new AsyncFunction(...PAGE_SCRIPT_PARAMS, script || "");
			return true;
		} catch {
			return false;
		}
	}
}

/** The script as a function of PAGE_SCRIPT_PARAMS; an async one when it awaits at its top level. */
export function compilePageScript(script) {
	const Kind = awaitsAtTopLevel(script) ? AsyncFunction : Function;
	return new Kind(...PAGE_SCRIPT_PARAMS, script || "");
}
