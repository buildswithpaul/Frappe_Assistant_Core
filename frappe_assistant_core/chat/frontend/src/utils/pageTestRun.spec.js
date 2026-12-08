import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { runPageTest, testTransport } from "./pageTestRun";

const PAGE = { title: "T", html: "<p>x</p>", style: "", script: "" };
const READ = "frappe_assistant_core.api.fac_page_test.read";
const WRITE = "frappe_assistant_core.api.fac_page_test.write";
const PAGE_EP = "frappe_assistant_core.api.fac_page_test.page";

// Stands in for createPageFrame, whose own behaviour has its spec; hooks are the options it was given.
function fakeFrame({ ready = true, texts = ["a"], acts = [] } = {}) {
	const made = {};
	const create = vi.fn((options) => {
		made.options = options;
		made.frame = {
			element: document.createElement("iframe"),
			dispose: vi.fn(),
			text: vi.fn(async () => (texts.length > 1 ? texts.shift() : texts[0])),
			whenIdle: vi.fn(async () => {}),
			act: vi.fn(async (step) => {
				made.steps = [...(made.steps || []), step];
				const next = acts.shift();
				if (next instanceof Error) throw next;
				return next || { found: true };
			}),
		};
		if (ready) queueMicrotask(() => options.onReady());
		return made.frame;
	});
	return { create, made };
}

const post = () => vi.fn(async (method) => (method === PAGE_EP ? PAGE : "ok"));

describe("testTransport", () => {
	it("sends a read method to read with the current step", async () => {
		const send = vi.fn(async () => "r");
		const transport = testTransport(send);
		transport.token = "tok";
		transport.step = 2;
		await transport.get("frappe.client.get_list", { doctype: "ToDo" });
		expect(send).toHaveBeenCalledWith(READ, { token: "tok", method: "frappe.client.get_list", args: { doctype: "ToDo" }, step: 2 });
	});

	it("sends a read-only check of an API method to read", async () => {
		const send = vi.fn(async () => true);
		const transport = testTransport(send);
		await transport.get("frappe_assistant_core.api.fac_page.is_page_api_method", { method: "m" });
		expect(send.mock.calls[0][0]).toBe(READ);
	});

	it("sends a GET of any other method to write", async () => {
		const send = vi.fn(async () => 1);
		await testTransport(send).get("my.custom.api", {});
		expect(send.mock.calls[0][0]).toBe(WRITE);
	});

	it("sends a POST to write", async () => {
		const send = vi.fn(async () => 1);
		await testTransport(send).post("frappe.client.insert", { doc: {} });
		expect(send.mock.calls[0][0]).toBe(WRITE);
		expect(send.mock.calls[0][1].method).toBe("frappe.client.insert");
	});

	it("lets a refused call reach the caller", async () => {
		const send = vi.fn(async () => {
			throw new Error("no");
		});
		await expect(testTransport(send).get("frappe.client.get", {})).rejects.toThrow("no");
	});
});

describe("runPageTest", () => {
	beforeEach(() => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] }));
	afterEach(() => vi.useRealTimers());

	const run = (fake, steps, send = post()) =>
		runPageTest({ token: "t", user: "u@x.com", steps, post: send, createFrame: fake.create, kitCss: ".k{}" });

	it("mounts as the user with the brief's options and reports each step", async () => {
		const fake = fakeFrame({ texts: ["a", "a", "b"] });
		const result = await run(fake, [{ action: "click", selector: "#a" }, { action: "type", selector: "#b", text: "hi" }]);
		expect(fake.made.options).toMatchObject({ user: "u@x.com", pageName: "", kitCss: ".k{}", page: PAGE });
		expect(await fake.made.options.askUser()).toBe("once");
		expect(result.load).toEqual({ errors: [], page_text: "a" });
		expect(result.steps).toHaveLength(2);
		expect(result.steps[0]).toMatchObject({ step: 1, action: "click", selector: "#a", found: true, page_text: "a", text_changed: false });
		expect(result.steps[1]).toMatchObject({ step: 2, text: "hi", page_text: "b", text_changed: true });
	});

	it("echoes the step's own text and reports the page text as page_text", async () => {
		const fake = fakeFrame({ texts: ["page"] });
		const result = await run(fake, [{ action: "type", selector: "#b", text: "hi" }]);
		expect(result.steps[0]).toMatchObject({ text: "hi", page_text: "page" });
	});

	it("runs step 2 after step 1 found nothing, hidden, or failed", async () => {
		const fake = fakeFrame({ acts: [{ found: false }, { found: true, hidden: true }, { found: true, error: "boom" }, new Error("lost")] });
		const steps = ["a", "b", "c", "d", "e"].map((s) => ({ action: "click", selector: `#${s}` }));
		const result = await run(fake, steps);
		expect(fake.made.frame.act).toHaveBeenCalledTimes(5);
		expect(result.steps.map((s) => [s.found, s.hidden, s.error])).toEqual([
			[false, undefined, undefined],
			[true, true, undefined],
			[true, undefined, "boom"],
			[false, undefined, "lost"],
			[true, undefined, undefined],
		]);
	});

	it("sets the transport's step before each step", async () => {
		const fake = fakeFrame();
		const send = post();
		fake.made.seen = [];
		const original = fake.create;
		const create = (options) => {
			const frame = original(options);
			frame.act = vi.fn(async () => {
				await options.transport.get("frappe.client.get", {});
				return { found: true };
			});
			return frame;
		};
		await runPageTest({ token: "t", user: "u", steps: [{ action: "click" }, { action: "click" }], post: send, createFrame: create });
		const steps = send.mock.calls.filter(([m]) => m === READ).map(([, a]) => a.step);
		expect(steps).toEqual([1, 2]);
	});

	it("collects errors per step and unsupported names apart from errors", async () => {
		const fake = fakeFrame();
		const frameAct = fake.create;
		const create = (options) => {
			const frame = frameAct(options);
			frame.act = vi.fn(async () => {
				options.onUnsupported("frappe.msgprint");
				options.onError("bad call");
				return { found: true };
			});
			return frame;
		};
		const result = await runPageTest({ token: "t", user: "u", steps: [{ action: "click" }], post: post(), createFrame: create });
		expect(result.steps[0].unsupported).toEqual(["frappe.msgprint"]);
		expect(result.steps[0].errors).toEqual(["bad call"]);
	});

	it("waits for a page still loading after ready, and keeps what it reported in load", async () => {
		// A script that awaits at its top level says ready at its first await; its later reads, and a
		// refusal it throws, arrive while the host waits for idle.
		const fake = fakeFrame({ texts: ["loaded", "after click"] });
		const create = (options) => {
			const frame = fake.create(options);
			let loading = true;
			frame.whenIdle = vi.fn(async () => {
				if (loading) options.onError("Insufficient Permission for Workstation");
				loading = false;
			});
			return frame;
		};
		const result = await runPageTest({ token: "t", user: "u", steps: [{ action: "click" }], post: post(), createFrame: create });
		expect(result.load.errors).toEqual(["Insufficient Permission for Workstation"]);
		expect(result.load.page_text).toBe("loaded");
		expect(result.steps[0].errors).toEqual([]);
	});

	it("reports a page that never becomes ready as a load error, without throwing", async () => {
		const fake = fakeFrame({ ready: false });
		const pending = run(fake, [{ action: "click", selector: "#a" }]);
		await vi.advanceTimersByTimeAsync(10000);
		const result = await pending;
		expect(result.load.errors).toHaveLength(1);
		expect(result.steps).toEqual([]);
		expect(fake.made.frame.dispose).toHaveBeenCalled();
	});

	it("stops waiting for an idle that never comes after 5 s, at load and at each step", async () => {
		const fake = fakeFrame();
		const create = (options) => {
			const frame = fake.create(options);
			frame.whenIdle = () => new Promise(() => {});
			return frame;
		};
		const pending = runPageTest({ token: "t", user: "u", steps: [{ action: "click" }], post: post(), createFrame: create });
		await vi.advanceTimersByTimeAsync(10000);
		expect((await pending).steps).toHaveLength(1);
	});

	it("mounts off-screen and removes and disposes the frame on success", async () => {
		const fake = fakeFrame();
		let mountedStyle;
		const create = (options) => {
			const frame = fake.create(options);
			const act = frame.act;
			frame.act = async (step) => {
				mountedStyle = { inDom: document.body.contains(frame.element), css: frame.element.style.cssText };
				return act(step);
			};
			return frame;
		};
		await runPageTest({ token: "t", user: "u", steps: [{ action: "click" }], post: post(), createFrame: create });
		expect(mountedStyle.inDom).toBe(true);
		expect(mountedStyle.css).toContain("left: -10000px");
		expect(mountedStyle.css).toContain("width: 720px");
		expect(document.body.contains(fake.made.frame.element)).toBe(false);
		expect(fake.made.frame.dispose).toHaveBeenCalledOnce();
	});

	it("keeps an unsupported name reported after the load text was read", async () => {
		const fake = fakeFrame();
		const create = (options) => {
			const frame = fake.create(options);
			const text = frame.text;
			frame.text = vi.fn(async () => {
				const value = await text();
				options.onUnsupported("frappe.msgprint");
				return value;
			});
			return frame;
		};
		const result = await runPageTest({ token: "t", user: "u", steps: [{ action: "click" }], post: post(), createFrame: create });
		expect(result.load.unsupported).toEqual(["frappe.msgprint"]);
	});

	it("stops at the deadline and returns the steps so far, the rest skipped, with a note", async () => {
		const fake = fakeFrame();
		const create = (options) => {
			const frame = fake.create(options);
			// A polling page: it never goes idle, so every step costs the full 5 s cap.
			frame.whenIdle = () => new Promise(() => {});
			return frame;
		};
		const steps = Array.from({ length: 20 }, (_, i) => ({ action: "click", selector: `#s${i}` }));
		const pending = runPageTest({ token: "t", user: "u", steps, post: post(), createFrame: create, deadlineMs: 12000 });
		await vi.advanceTimersByTimeAsync(60000);
		const result = await pending;
		expect(result.steps).toHaveLength(20);
		const ran = result.steps.filter((s) => !s.skipped);
		expect(ran.length).toBeGreaterThanOrEqual(2);
		expect(ran.length).toBeLessThan(20);
		expect(result.steps[19]).toEqual({ step: 20, action: "click", selector: "#s19", skipped: true });
		expect(result.note).toBe("Stopped at the 50 s time limit; later steps did not run.");
		expect(fake.made.frame.dispose).toHaveBeenCalled();
	});

	it("bounds a step whose act never answers by the deadline", async () => {
		const fake = fakeFrame();
		const create = (options) => {
			const frame = fake.create(options);
			frame.act = () => new Promise(() => {});
			return frame;
		};
		const pending = runPageTest({ token: "t", user: "u", steps: [{ action: "click" }, { action: "click" }], post: post(), createFrame: create, deadlineMs: 3000 });
		await vi.advanceTimersByTimeAsync(10000);
		const result = await pending;
		expect(result.steps[0].found).toBe(false);
		expect(result.steps[1].skipped).toBe(true);
		expect(result.note).toMatch(/time limit/);
	});

	it("has no note when the run finishes in time", async () => {
		const result = await run(fakeFrame(), [{ action: "click" }]);
		expect(result.note).toBeUndefined();
	});

	// The throw stands in for an unexpected fault in the run; the frame's own calls never throw here.
	it("removes and disposes the frame when a step throws unexpectedly", async () => {
		const fake = fakeFrame();
		const create = (options) => {
			const frame = fake.create(options);
			frame.whenIdle = async () => {
				throw new Error("kaboom");
			};
			return frame;
		};
		await expect(
			runPageTest({ token: "t", user: "u", steps: [{ action: "click" }], post: post(), createFrame: create }),
		).rejects.toThrow("kaboom");
		expect(fake.made.frame.dispose).toHaveBeenCalledOnce();
		expect(document.body.contains(fake.made.frame.element)).toBe(false);
	});
});
