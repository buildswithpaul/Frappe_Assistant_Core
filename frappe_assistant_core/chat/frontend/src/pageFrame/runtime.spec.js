import { EXAMPLE_SITE } from "@/utils/__tests__/pageFormatCases";
import { makeBlocks } from "@/utils/pageBlocks";
import { report } from "@/utils/pageReport";

// The frame's config, as pageFrameDoc.js writes it from get_page's response.
beforeAll(async () => {
	const config = document.createElement("script");
	config.type = "application/json";
	config.id = "fac-page-config";
	config.textContent = JSON.stringify({ user: "avery@example.com", format_settings: EXAMPLE_SITE });
	document.head.append(config);
	document.body.innerHTML = '<div class="fac-page-root"></div>';
	// jsdom has no ResizeObserver; the runtime only reports the page's height with it.
	globalThis.ResizeObserver = class {
		observe() {}
	};
	await import("./runtime");
});

describe("the personal page frame's runtime", () => {
	it("gives the page a frappe.format with the site's settings from its config", () => {
		let frappe;
		window.__fac_page.run((root_element, pageFrappe) => (frappe = pageFrappe));
		expect(frappe.format(79360, { fieldtype: "Currency" })).toBe("₹ 79,360.00");
		expect(frappe.session.user).toBe("avery@example.com");
	});

	it("gives the page fac.report, which asks the host which reports the viewer may run", async () => {
		// The frame loads the bundle that sets window.fac_page_charts before the page runs.
		window.fac_page_charts = { report };
		const posted = vi.spyOn(window, "postMessage");
		let fac;
		window.__fac_page.run((root_element, pageFrappe, translate, pageFac) => (fac = pageFac));
		fac.report("Profit and Loss Statement", { company: "C" });
		await Promise.resolve();
		const call = posted.mock.calls.map(([message]) => message).find((message) => message.op === "call");
		expect(call).toMatchObject({
			method: "frappe_assistant_core.api.fac_page.report_access",
			args: { reports: ["Profit and Loss Statement"] },
		});
		posted.mockRestore();
	});

	it("gives the page fac.canWrite, which asks the host about the viewer's permission", async () => {
		window.fac_page_charts = { report, makeBlocks };
		const posted = vi.spyOn(window, "postMessage");
		let fac;
		window.__fac_page.run((root_element, pageFrappe, translate, pageFac) => (fac = pageFac));
		fac.canWrite("ToDo", "T-1");
		await Promise.resolve();
		const call = posted.mock.calls.map(([message]) => message).find((message) => message.op === "call");
		expect(call).toMatchObject({ method: "frappe.client.has_permission", args: { doctype: "ToDo", docname: "T-1", perm_type: "write" } });
		posted.mockRestore();
	});

	it("fac.link in a personal page posts open to the host, not a navigation", () => {
		// The frame loads the bundle that sets window.fac_page_charts before the page runs.
		window.fac_page_charts = { report, makeBlocks };
		const posted = vi.spyOn(window, "postMessage");
		let fac;
		window.__fac_page.run((root_element, pageFrappe, translate, pageFac) => (fac = pageFac));
		const link = fac.link("Sales Order", "SAL-ORD-1");
		const click = new MouseEvent("click", { bubbles: true, cancelable: true });
		link.dispatchEvent(click);
		expect(click.defaultPrevented).toBe(true);
		expect(posted.mock.calls.map(([message]) => message)).toContainEqual({
			fac_page: 1,
			op: "open",
			doctype: "Sales Order",
			name: "SAL-ORD-1",
		});
		posted.mockRestore();
	});

	it("gives the page fac.list, which resolves null for a refusal and reports no error", async () => {
		window.fac_page_charts = { report, makeBlocks };
		const posted = vi.spyOn(window, "postMessage");
		let fac;
		window.__fac_page.run((root_element, pageFrappe, translate, pageFac) => (fac = pageFac));
		posted.mockClear();
		const rows = fac.list("Purchase Order", { fields: ["name"] });
		await Promise.resolve();
		const call = posted.mock.calls.map(([message]) => message).find((message) => message.op === "call");
		expect(call).toMatchObject({ method: "frappe.client.get_list", type: "GET", quiet_refusal: true });
		expect(call.args).toMatchObject({ doctype: "Purchase Order", fields: ["name"], limit_page_length: 0 });
		// The host replies 403 when the viewer's roles cannot read Purchase Order.
		const reply = { fac_page: 1, op: "reply", id: call.id, ok: false, error: { message: "No permission", status: 403 } };
		window.dispatchEvent(new MessageEvent("message", { data: reply, source: window }));
		expect(await rows).toBeNull();
		expect(posted.mock.calls.map(([message]) => message).some((message) => message.op === "error")).toBe(false);
		posted.mockRestore();
	});

	it("gives the page fac.hasRole, which asks the host for the viewer's roles", async () => {
		window.fac_page_charts = { report, makeBlocks };
		const posted = vi.spyOn(window, "postMessage");
		let fac;
		window.__fac_page.run((root_element, pageFrappe, translate, pageFac) => (fac = pageFac));
		fac.hasRole("Sales User");
		await Promise.resolve();
		const call = posted.mock.calls.map(([message]) => message).find((message) => message.op === "call" && message.method.endsWith("my_roles"));
		expect(call).toBeTruthy();
		posted.mockRestore();
	});

	it("presents the page's sections when the host asks, and forwards the keys only meanwhile", async () => {
		document.querySelector(".fac-page-root").innerHTML =
			'<section class="mk-section" data-title="Company"></section><section class="mk-section" data-title="Finance"></section>';
		const posted = vi.spyOn(window, "postMessage");
		const fromHost = (data) => window.dispatchEvent(new MessageEvent("message", { data: { fac_page: 1, ...data }, source: window }));
		fromHost({ op: "present", id: 7, command: "start" });
		const result = posted.mock.calls.map(([m]) => m).find((m) => m.op === "present_result" && m.id === 7);
		expect(result.state).toMatchObject({ index: 0, count: 2 });
		document.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight" }));
		expect(posted.mock.calls.map(([m]) => m)).toContainEqual(expect.objectContaining({ op: "present_key", key: "next" }));
		fromHost({ op: "present", id: 8, command: "stop" });
		posted.mockClear();
		document.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight" }));
		expect(posted.mock.calls.map(([m]) => m).some((m) => m.op === "present_key")).toBe(false);
		posted.mockRestore();
	});

	it("switches the page to the theme the host names, and to light for anything else", () => {
		const fromHost = (data) => window.dispatchEvent(new MessageEvent("message", { data: { fac_page: 1, ...data }, source: window }));
		fromHost({ op: "theme", theme: "dark" });
		expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
		fromHost({ op: "theme", theme: "sepia" });
		expect(document.documentElement.getAttribute("data-theme")).toBe("light");
	});
});
