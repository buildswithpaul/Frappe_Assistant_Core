import { afterEach, describe, expect, it, vi } from "vitest";

// A personal page's frame forbids 'unsafe-eval' (pageFrameCsp), and the frame runtime bundles this
// module through pageRuntime.js. Chrome refuses `new Function` there with an EvalError, as here.
function refuseEval() {
	const refuse = () => {
		throw new EvalError("Evaluating a string as JavaScript violates the Content Security Policy");
	};
	vi.stubGlobal("Function", new Proxy(Function, { apply: refuse, construct: refuse }));
}

describe("pageScript where eval is refused", () => {
	afterEach(() => {
		vi.unstubAllGlobals();
		vi.resetModules();
	});

	it("loads, so the frame runtime that bundles it can start", async () => {
		refuseEval();
		vi.resetModules();
		await expect(import("./pageScript.js")).resolves.toBeTruthy();
	});

	it("reports no top-level await rather than throwing", async () => {
		refuseEval();
		vi.resetModules();
		const { awaitsAtTopLevel } = await import("./pageScript.js");
		expect(awaitsAtTopLevel("await fetchRows();")).toBe(false);
	});
});
