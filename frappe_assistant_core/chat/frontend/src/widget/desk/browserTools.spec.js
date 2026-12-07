import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const h2c = vi.hoisted(() => ({ options: null, overlayDuringCapture: null, fail: false }));
vi.mock("html2canvas-pro", () => ({
	default: async (_el, options) => {
		h2c.options = options;
		h2c.overlayDuringCapture = document.getElementById("fac-screenshot-overlay");
		if (h2c.fail) throw new Error("capture exploded");
		return { width: 1, height: 1, toBlob: (cb) => cb(null) };
	},
}));
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// startBrowserTools polls for the realtime socket for 10 s and registers its listener once per
// module, so a test that starts it must not leave either behind for the next test or the runner.
afterEach(async () => {
	const tools = await import("./browserTools.js");
	tools.stopBrowserTools();
	tools.default._initialized = false;
});

const toolsJs = resolve(process.cwd(), "src/widget/desk/browserTools.js");
const src = () => readFileSync(toolsJs, "utf8");

// The progress reports (received, awaiting_user, executing) and their order are the
// dispatcher's: see utils/browserToolDispatch.spec.js.

describe("capture library", () => {
	it("bundles html2canvas-pro, never the unmaintained 1.4.1", () => {
		const pkg = JSON.parse(readFileSync(resolve(process.cwd(), "package.json"), "utf8"));
		expect(pkg.dependencies["html2canvas-pro"]).toBe("2.3.8");
		expect(pkg.dependencies.html2canvas).toBeUndefined();
		expect(src()).toMatch(/import\("html2canvas-pro"\)/);
	});
});

describe("screenshot capture bounds", () => {
	it("caps devicePixelRatio scaling", () => {
		const body = src();
		expect(body).toMatch(/const wantedScale = Math\.min\(window\.devicePixelRatio \|\| 1, MAX_SCREENSHOT_SCALE\)/);
		expect(body).toMatch(/fitScreenshot\(\{ \.\.\.page, scale: wantedScale \}\)/);
		expect(body).toMatch(/const MAX_SCREENSHOT_SCALE = 1\.5/);
	});

	it("overrides html2canvas' 15s-per-image default", () => {
		const body = src();
		expect(body).toMatch(/imageTimeout: SCREENSHOT_IMAGE_TIMEOUT_MS/);
		const value = body.match(/const SCREENSHOT_IMAGE_TIMEOUT_MS = (\d+)/);
		expect(value).not.toBeNull();
		expect(Number(value[1])).toBeLessThan(15000);
	});

	it("caps full-page height", () => {
		expect(src()).toMatch(
			/Math\.min\(document\.body\.scrollHeight, MAX_SCREENSHOT_HEIGHT_PX\)/
		);
	});

	it("does not allow tainting — toBlob throws on a tainted canvas", () => {
		expect(src()).toMatch(/allowTaint: false/);
		expect(src()).not.toMatch(/allowTaint: true/);
	});

	it("handles the null blob an oversized canvas produces", () => {
		// Without this, `new File([null])` uploads the 4-byte string "null" and
		// the upload endpoint rejects it as a magic-byte mismatch.
		const body = src();
		const blobAt = body.indexOf("canvas.toBlob(resolve");
		const guardAt = body.indexOf("if (!blob)");

		expect(guardAt).toBeGreaterThan(blobAt);
		expect(body.slice(guardAt, guardAt + 400)).toMatch(/Screenshot too large/);
	});
});

describe("a call arriving while the panel is closed", () => {
	it("acknowledges receipt first, then asks to open the panel for confirmation", async () => {
		const handlers = {};
		const calls = [];
		globalThis.frappe = {
			realtime: { socket: { connected: true }, on: (e, fn) => (handlers[e] = fn) },
			call: vi.fn(async ({ method, args }) => {
				calls.push([method.split(".").pop(), args && args.state]);
				return { message: [] };
			}),
		};
		const { startBrowserTools } = await import("./browserTools.js");
		const confirm = vi.fn(async () => "deny");
		startBrowserTools({ getSessionId: () => "s1", confirm });
		await handlers.faco_browser_tool_call({ call_id: "c1", session_id: "s1", tool_name: "take_screenshot", params: {} });
		expect(calls[0]).toEqual(["submit_browser_tool_ack", "received"]);
		expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ tool_name: "take_screenshot" }));
	});
});

describe("get_page_context honours the DOM-extraction privacy switch", () => {
	let pageContext;
	let tools;
	let jq;
	beforeEach(async () => {
		vi.resetModules(); // deps live at module scope; each case starts from the defaults
		globalThis.frappe = { get_route: () => [] };
		jq = vi.fn(() => {
			throw new Error("DOM must not be read");
		});
		window.$ = jq;
		const mod = await import("./browserTools.js");
		tools = mod;
		pageContext = (await import("./pageContext.js")).default;
	});
	afterEach(() => {
		vi.restoreAllMocks();
		delete window.$;
	});

	it("extracts no DOM when the operator switched it off", async () => {
		tools.startBrowserTools({
			getWidgetSettings: () => ({ privacy: { enable_dom_extraction: false } }),
		});
		const result = await tools.default.handlers.get_page_context();
		expect(jq).not.toHaveBeenCalled();
		expect(result.dom_content).not.toMatch(/Visible Text|Structured Data/);
	});

	it("does not extract by default, before the launcher supplies settings", async () => {
		tools.startBrowserTools({});
		await tools.default.handlers.get_page_context();
		expect(jq).not.toHaveBeenCalled();
	});

	it("attempts extraction, with the settings it was given, when enabled", async () => {
		const settings = { privacy: { enable_dom_extraction: true } };
		const spy = vi.spyOn(pageContext, "extract_screen_content").mockResolvedValue("EXTRACTED");
		tools.startBrowserTools({ getWidgetSettings: () => settings });
		const result = await tools.default.handlers.get_page_context();
		expect(spy).toHaveBeenCalledWith(expect.anything(), settings);
		expect(result.dom_content).toBe("EXTRACTED");
	});
});

describe("take_screenshot fits a tall Desk page to the model's size limit", () => {
	function tallDocument(height) {
		// jsdom lays nothing out: the size a long Desk report has.
		const restore = [];
		for (const el of [document.body, document.documentElement]) {
			for (const [key, value] of [["scrollWidth", 1280], ["scrollHeight", height]]) {
				Object.defineProperty(el, key, { value, configurable: true });
				restore.push(() => delete el[key]);
			}
		}
		return () => restore.forEach((undo) => undo());
	}

	it("draws a 10,000 px tall page at a scale that keeps it under 8000 px", async () => {
		const { default: tools } = await import("./browserTools.js");
		const restore = tallDocument(10000);
		try {
			await tools.handlers.take_screenshot({ full_page: true });
		} finally {
			restore();
		}
		expect(10000 * h2c.options.scale).toBeLessThanOrEqual(8000);
		expect(h2c.options.height).toBeUndefined();
	});

	it("cuts a 30,000 px page at the smallest readable scale", async () => {
		const { default: tools } = await import("./browserTools.js");
		const restore = tallDocument(30000);
		try {
			await tools.handlers.take_screenshot({ full_page: true });
		} finally {
			restore();
		}
		expect(h2c.options.scale).toBe(0.5);
		expect(h2c.options.height * h2c.options.scale).toBeLessThanOrEqual(8000);
	});
});

describe("take_screenshot hides the widget hosts from the capture", () => {
	it("hides both shadow hosts, the capture overlay and the legacy widget in the clone", async () => {
		const { default: tools } = await import("./browserTools.js");
		await tools.handlers.take_screenshot({});
		const els = {};
		const sel = ["#fac-widget-launcher", "#fac-widget-panel", "#fac-screenshot-overlay", ".faco-widget"];
		sel.forEach((q) => (els[q] = { style: {} }));
		h2c.options.onclone({ querySelector: (q) => els[q] || null });
		sel.forEach((q) => expect(els[q].style.display).toBe("none"));
	});

	it("shows its overlay only while capturing", async () => {
		const { default: tools } = await import("./browserTools.js");
		h2c.overlayDuringCapture = null;
		await tools.handlers.take_screenshot({});
		expect(h2c.overlayDuringCapture).not.toBeNull();
		expect(document.getElementById("fac-screenshot-overlay")).toBeNull();
	});

	it("removes its overlay even when the capture throws", async () => {
		const { default: tools } = await import("./browserTools.js");
		h2c.fail = true;
		try {
			const result = await tools.handlers.take_screenshot({});
			expect(result.error).toMatch(/capture exploded/);
		} finally {
			h2c.fail = false;
		}
		expect(h2c.overlayDuringCapture).not.toBeNull();
		expect(document.getElementById("fac-screenshot-overlay")).toBeNull();
	});
});

describe("the confirmation gate fails closed", () => {
	let tools;
	let calls;
	let run;
	const DECLINED = /declined/;

	beforeEach(async () => {
		vi.resetModules();
		calls = [];
		globalThis.frappe = {
			get_route: () => [],
			realtime: { socket: {}, on: () => {} },
			call: vi.fn(async ({ method, args }) => {
				calls.push({ name: method.split(".").pop(), args });
				return { message: [] };
			}),
		};
		tools = (await import("./browserTools.js")).default;
		run = vi.spyOn(tools.handlers, "take_screenshot").mockResolvedValue({ success: true });
	});
	afterEach(() => vi.restoreAllMocks());

	const start = async (confirm) => {
		(await import("./browserTools.js")).startBrowserTools({
			getSessionId: () => "s1",
			confirm,
		});
	};
	const call = (id, extra = {}) =>
		tools._handleToolCall({ call_id: id, tool_name: "take_screenshot", params: {}, ...extra });
	const submits = () => calls.filter((c) => c.name === "submit_browser_tool_result");

	it("denies and never runs the tool when confirm throws", async () => {
		await start(async () => {
			throw new Error("card crashed");
		});
		await call("a1");
		expect(run).not.toHaveBeenCalled();
		expect(submits()[0].args.error).toMatch(DECLINED);
	});

	it.each([undefined, null, "rejected", "Approve", ""])(
		"denies on the unexpected decision %j",
		async (decision) => {
			await start(async () => decision);
			await call("b1");
			expect(run).not.toHaveBeenCalled();
			expect(submits()[0].args.error).toMatch(DECLINED);
		}
	);

	it("asks before a page test, naming the user the page is opened as", async () => {
		const test = vi.spyOn(tools.handlers, "test_page_as").mockResolvedValue({ steps: [] });
		const confirm = vi.fn(async () => "approve");
		await start(confirm);
		await tools._handleToolCall({
			call_id: "pt1",
			tool_name: "test_page_as",
			params: { token: "t", user: "ann@x.com", steps: [] },
		});
		expect(confirm.mock.calls[0][0].copy.detail).toBe(
			"FACO wants to open the page as ann@x.com to test it. Nothing is saved."
		);
		expect(test).toHaveBeenCalledTimes(1);
	});

	it("does not carry trust for a test as one user over to another user", async () => {
		const test = vi.spyOn(tools.handlers, "test_page_as").mockResolvedValue({ steps: [] });
		const confirm = vi.fn(async () => "trust");
		await start(confirm);
		const as = (id, user) =>
			tools._handleToolCall({ call_id: id, tool_name: "test_page_as", params: { token: "t", user, steps: [] } });
		await as("tr1", "ann@x.com");
		await as("tr2", "ann@x.com");
		await as("tr3", "bob@x.com");
		expect(confirm).toHaveBeenCalledTimes(2);
		expect(confirm.mock.calls[1][0].params.user).toBe("bob@x.com");
		expect(test).toHaveBeenCalledTimes(3);
	});

	it("does not run a page test the user declines", async () => {
		const test = vi.spyOn(tools.handlers, "test_page_as").mockResolvedValue({});
		await start(async () => "reject");
		await tools._handleToolCall({ call_id: "pt2", tool_name: "test_page_as", params: { token: "t", user: "u", steps: [] } });
		expect(test).not.toHaveBeenCalled();
	});

	it("runs on approve", async () => {
		await start(async () => "approve");
		await call("p1");
		expect(run).toHaveBeenCalledTimes(1);
	});

	it("trust runs the tool and is not asked again for the same tool", async () => {
		const confirm = vi.fn(async () => "trust");
		await start(confirm);
		await call("t1");
		await call("t2");
		expect(confirm).toHaveBeenCalledTimes(1);
		expect(run).toHaveBeenCalledTimes(2);
	});

	describe("trust_page", () => {
		const setRoute = (route) => {
			globalThis.frappe.get_route = () => route;
		};
		// Rest args, not a default: a default would turn an undefined session id into "s1".
		const startAs = async (confirm, ...sid) => {
			const id = sid.length ? sid[0] : "s1";
			(await import("./browserTools.js")).startBrowserTools({ getSessionId: () => id, confirm });
		};

		it("is not asked again for the same tool, route and chat", async () => {
			const confirm = vi.fn(async () => "trust_page");
			setRoute(["Form", "Task", "T-1"]);
			await startAs(confirm);
			await call("g1");
			await call("g2");
			expect(confirm).toHaveBeenCalledTimes(1);
			expect(run).toHaveBeenCalledTimes(2);
		});

		it("asks again on another route", async () => {
			const confirm = vi.fn(async () => "trust_page");
			setRoute(["Form", "Task", "T-1"]);
			await startAs(confirm);
			await call("r1");
			setRoute(["Form", "Task", "T-2"]);
			await call("r2");
			expect(confirm).toHaveBeenCalledTimes(2);
		});

		it("asks again in another chat", async () => {
			const confirm = vi.fn(async () => "trust_page");
			setRoute(["List", "Task"]);
			await startAs(confirm, "s1");
			await call("c1");
			await startAs(confirm, "s2");
			await call("c2");
			expect(confirm).toHaveBeenCalledTimes(2);
		});

		it("covers only the tool that was trusted", async () => {
			const confirm = vi.fn(async () => "trust_page");
			setRoute(["List", "Task"]);
			await startAs(confirm);
			await call("d1");
			vi.spyOn(tools.handlers, "get_form_data").mockResolvedValue({ success: true });
			await tools._handleToolCall({ call_id: "d2", tool_name: "get_form_data", params: {} });
			expect(confirm).toHaveBeenCalledTimes(2);
		});

		it.each([null, "", undefined])("never stores trust without a session id (%j)", async (sid) => {
			const confirm = vi.fn(async () => "trust_page");
			setRoute(["List", "Task"]);
			await startAs(confirm, sid);
			await call("n1");
			await call("n2");
			expect(confirm).toHaveBeenCalledTimes(2);
			expect(run).toHaveBeenCalledTimes(2);
		});

		it("stores nothing when the route changes while the card is open", async () => {
			setRoute(["Form", "Task", "T-1"]);
			const confirm = vi.fn(async () => {
				setRoute(["Form", "Task", "T-2"]);
				return "trust_page";
			});
			await startAs(confirm);
			await call("m1");
			expect(run).toHaveBeenCalledTimes(1);
			await call("m2");
			expect(confirm).toHaveBeenCalledTimes(2);
		});

		it("does not let a route segment containing a slash stand in for two segments", async () => {
			const confirm = vi.fn(async () => "trust_page");
			setRoute(["Form", "Task", "a/b"]);
			await startAs(confirm);
			await call("k1");
			setRoute(["Form", "Task", "a", "b"]);
			await call("k2");
			expect(confirm).toHaveBeenCalledTimes(2);
		});

		it("does not make the tool trusted everywhere", async () => {
			const confirm = vi.fn(async () => "trust_page");
			setRoute(["List", "Task"]);
			await startAs(confirm);
			await call("e1");
			setRoute(["List", "ToDo"]);
			await call("e2");
			expect(confirm).toHaveBeenCalledTimes(2);
		});
	});

	it("ignores a call addressed to another session: no ack, no prompt, no result", async () => {
		const confirm = vi.fn(async () => "approve");
		await start(confirm);
		await call("o1", { session_id: "other" });
		expect(calls).toEqual([]);
		expect(confirm).not.toHaveBeenCalled();
		expect(run).not.toHaveBeenCalled();
	});
});

describe("the real test_page_as handler in the widget", () => {
	let tools;
	beforeEach(async () => {
		vi.resetModules();
		globalThis.frappe = { call: vi.fn(), get_route: () => [], realtime: { socket: {}, on: () => {} } };
		tools = (await import("./browserTools.js")).default;
	});
	afterEach(() => {
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it("sends the page fetch with fetch, never frappe.call, and loads the kit with the asset version", async () => {
		const urls = [];
		vi.stubGlobal(
			"fetch",
			vi.fn(async (url) => {
				urls.push(String(url));
				if (String(url).includes("mockup_kit.css")) return new Response(".kit{}", { status: 200 });
				return new Response(JSON.stringify({ message: null }), { status: 200 });
			}),
		);
		const frame = { element: document.createElement("iframe"), dispose: vi.fn(), text: async () => "", whenIdle: async () => {}, act: async () => ({ found: true }) };
		vi.doMock("@/utils/pageFrameHost", async (original) => ({
			...(await original()),
			createPageFrame: (options) => {
				queueMicrotask(() => options.onReady());
				return frame;
			},
		}));
		await tools.handlers.test_page_as({ token: "t", user: "u", steps: [{ action: "click" }] });
		expect(urls.some((u) => u.includes("/api/method/frappe_assistant_core.api.fac_page_test.page"))).toBe(true);
		expect(urls.some((u) => /mockup_kit\.css\?v=/.test(u))).toBe(true);
		expect(globalThis.frappe.call).not.toHaveBeenCalled();
	});

	it("goes on with an empty kit and says so when the kit fails to load", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async (url) =>
				String(url).includes("mockup_kit.css")
					? new Response("<html>not found</html>", { status: 404 })
					: new Response(JSON.stringify({ message: null }), { status: 200 }),
			),
		);
		let kit;
		vi.doMock("@/utils/pageFrameHost", async (original) => ({
			...(await original()),
			createPageFrame: (options) => {
				kit = options.kitCss;
				queueMicrotask(() => options.onReady());
				return { element: document.createElement("iframe"), dispose() {}, text: async () => "", whenIdle: async () => {}, act: async () => ({ found: true }) };
			},
		}));
		const result = await tools.handlers.test_page_as({ token: "t", user: "u", steps: [] });
		expect(kit).toBe("");
		expect(result.load.errors[0]).toMatch(/style could not be loaded/);
	});
});
