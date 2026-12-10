import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PAGE_READ_METHODS, createPageFrame, fetchTransport, readCall } from "./pageFrameHost";

const PAGE = { title: "Sales", html: "<p>Sales</p>", style: "", script: "" };

let frame;
let pageWindow;
let other;
let transport;
let askUser;
const PAGE_API_CHECK = "frappe_assistant_core.api.fac_page.is_page_api_method";
// The calls sent for the page, leaving out the host's own check on page trust.
const sentGets = () => transport.get.mock.calls.filter(([method]) => method !== PAGE_API_CHECK);
let pageCount = 0;
let replies;

// jsdom runs no srcdoc frame, so a real window stands in for the page's frame: the host reads the
// outer frame's first child, as the browser gives it, and posts its replies there.
function mountFrame(options = {}) {
	// Each test gets its own page name, so a method trusted for one page never carries into the next.
	frame = createPageFrame({
		page: PAGE,
		kitCss: "",
		user: "avery@example.com",
		pageName: `sales-${++pageCount}`,
		transport,
		askUser,
		...options,
	});
	Object.defineProperty(frame.element, "contentWindow", { value: { frames: [pageWindow] } });
	return frame;
}

function fromPage(data, source = pageWindow) {
	window.dispatchEvent(new MessageEvent("message", { data: { fac_page: 1, ...data }, source }));
}

const reply = (id) => replies.find((r) => r.op === "reply" && r.id === id);
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
	const holders = [document.createElement("iframe"), document.createElement("iframe")];
	holders.forEach((el) => document.body.append(el));
	[pageWindow, other] = holders.map((el) => el.contentWindow);
	replies = [];
	vi.spyOn(pageWindow, "postMessage").mockImplementation((message) => replies.push(message));
	// The site says sales_feed is a Server Script API method; every other read answers with rows.
	transport = {
		get: vi.fn(async (method, args) => (method === PAGE_API_CHECK ? args.method === "sales_feed" : [{ name: "SINV-1" }])),
		post: vi.fn(async () => ({ ok: 1 })),
	};
	askUser = vi.fn(async () => "once");
});

afterEach(() => {
	frame?.dispose();
	document.body.innerHTML = "";
	vi.restoreAllMocks();
});

describe("createPageFrame", () => {
	it("builds the outer frame with scripts only", () => {
		const { element } = mountFrame();
		expect(element.getAttribute("sandbox")).toBe("allow-scripts");
		expect(element.getAttribute("referrerpolicy")).toBe("no-referrer");
		expect(element.srcdoc).toContain("fac_page_frame.js");
	});

	it("hands the frame the site's format settings get_page served with the page", () => {
		const format_settings = { number_format: "#.###,##", currency: "EUR", currencies: {} };
		const { element } = mountFrame({ page: { ...PAGE, format_settings } });
		const outer = new DOMParser().parseFromString(element.srcdoc, "text/html");
		const inner = new DOMParser().parseFromString(outer.querySelector("iframe").getAttribute("srcdoc"), "text/html");
		expect(JSON.parse(inner.getElementById("fac-page-config").textContent).format_settings).toEqual(format_settings);
	});

	it("ignores a message from any window but the page's own frame", async () => {
		mountFrame();
		fromPage({ op: "call", id: 1, method: "frappe.client.get_list", args: {}, type: "GET" }, other);
		fromPage({ op: "call", id: 2, method: "frappe.client.get_list", args: {}, type: "GET" }, window);
		await settle();
		expect(transport.get).not.toHaveBeenCalled();
		expect(replies).toEqual([]);
	});

	it("serves an allowlisted read as GET, with no prompt, and replies with its message", async () => {
		mountFrame();
		fromPage({ op: "call", id: 1, method: "frappe.client.get_list", args: { doctype: "Sales Invoice" }, type: "GET" });
		await settle();
		expect(transport.get).toHaveBeenCalledWith("frappe.client.get_list", { doctype: "Sales Invoice" });
		expect(askUser).not.toHaveBeenCalled();
		expect(transport.post).not.toHaveBeenCalled();
		expect(reply(1)).toEqual({ fac_page: 1, op: "reply", id: 1, ok: true, message: [{ name: "SINV-1" }] });
	});

	it("keeps an allowlisted read on GET even when the script asked for POST", async () => {
		mountFrame();
		fromPage({ op: "call", id: 1, method: "frappe.client.get_count", args: { doctype: "ToDo" }, type: "POST" });
		await settle();
		expect(transport.get).toHaveBeenCalledOnce();
		expect(transport.post).not.toHaveBeenCalled();
		expect(askUser).not.toHaveBeenCalled();
	});

	it("asks before any other method, even one sent as GET, and runs nothing until allowed", async () => {
		// GET rollback stops database writes, not a queued job, an email or an outbound request.
		askUser.mockResolvedValue(false);
		mountFrame();
		fromPage({ op: "call", id: 1, method: "sales_feed", args: { months: 6 }, type: "GET" });
		await settle();
		expect(askUser).toHaveBeenCalledWith(
			expect.objectContaining({
				message: "This page wants to run sales_feed with these values.",
				fields: [{ name: "months", value: "6" }],
				trustable: true,
			}),
		);
		expect(sentGets()).toEqual([]);
		expect(transport.post).not.toHaveBeenCalled();
		expect(reply(1)).toMatchObject({ ok: false, error: { message: "The user did not allow this." } });
	});

	it("offers Allow for this page only when the site says the name is a Server Script API method", async () => {
		askUser.mockResolvedValue(false);
		mountFrame();
		fromPage({ op: "call", id: 1, method: "other_feed", args: {} });
		await settle();
		expect(transport.get).toHaveBeenCalledWith(PAGE_API_CHECK, { method: "other_feed" });
		expect(askUser.mock.calls[0][0].trustable).toBe(false);
	});

	it("refuses a method name that is not a plain dotted path, asking and sending nothing", async () => {
		mountFrame();
		["x%2e..%2fsavedocs", "a/b", "a?cmd=x", "../x"].forEach((method, i) =>
			fromPage({ op: "call", id: i + 1, method, args: {} }),
		);
		await settle();
		expect(askUser).not.toHaveBeenCalled();
		expect(transport.get).not.toHaveBeenCalled();
		expect(transport.post).not.toHaveBeenCalled();
		for (const id of [1, 2, 3, 4]) expect(reply(id).ok).toBe(false);
	});

	it("lets a page that was refused three times only read", async () => {
		askUser.mockResolvedValue(false);
		mountFrame({ pageName: "sales-three" });
		for (let id = 1; id <= 3; id++) {
			fromPage({ op: "call", id, method: `feed_${id}`, args: {} });
			await settle();
		}
		fromPage({ op: "call", id: 4, method: "feed_4", args: {} });
		fromPage({ op: "call", id: 5, method: "frappe.client.get_count", args: {}, type: "GET" });
		await settle();
		expect(askUser).toHaveBeenCalledTimes(3);
		expect(reply(4)).toMatchObject({ ok: false, error: { message: "The user did not allow this." } });
		expect(reply(5).ok).toBe(true);
	});

	it("refuses reads past two hundred waiting", async () => {
		transport.get.mockImplementation(() => new Promise(() => {}));
		mountFrame();
		for (let id = 1; id <= 209; id++) fromPage({ op: "call", id, method: "frappe.client.get_count", args: {}, type: "GET" });
		await settle();
		expect(reply(209)).toMatchObject({ ok: false, error: { message: "Too many reads are waiting." } });
		expect(reply(208)).toBeUndefined();
	});

	it("asks before an aliased write, whatever its name or type", async () => {
		askUser.mockResolvedValue(false);
		mountFrame();
		for (const [id, method] of [
			[1, "frappe.desk.form.save.savedocs"],
			[2, "frappe.client.insert_many"],
			[3, "run_doc_method"],
		]) {
			fromPage({ op: "call", id, method, args: {}, type: "GET" });
		}
		await settle();
		expect(askUser).toHaveBeenCalledTimes(3);
		expect(transport.get).not.toHaveBeenCalled();
		expect(transport.post).not.toHaveBeenCalled();
	});

	it("sends an allowed method with the type the script asked for, or GET then POST", async () => {
		transport.get.mockRejectedValueOnce(Object.assign(new Error("Not permitted"), { status: 403 }));
		mountFrame();
		fromPage({ op: "call", id: 1, method: "my_app.api.close_invoice", args: { name: "X" } });
		await settle();
		expect(askUser).toHaveBeenCalledOnce();
		expect(transport.get).toHaveBeenCalledWith("my_app.api.close_invoice", { name: "X" });
		expect(transport.post).toHaveBeenCalledWith("my_app.api.close_invoice", { name: "X" });
	});

	it("remembers Allow for this page for that method, on this version of the page only", async () => {
		askUser.mockResolvedValue("page");
		mountFrame({ pageName: "sales-trust" });
		fromPage({ op: "call", id: 1, method: "sales_feed", args: {} });
		fromPage({ op: "call", id: 2, method: "sales_feed", args: {} });
		await settle();
		await settle();
		expect(askUser).toHaveBeenCalledOnce();
		expect(sentGets()).toHaveLength(2);

		// Another method on the same page still asks.
		fromPage({ op: "call", id: 3, method: "other_feed", args: {} });
		await settle();
		expect(askUser).toHaveBeenCalledTimes(2);

		// A new version of the same page starts afresh: its code has not earned the trust.
		frame.dispose();
		mountFrame({ pageName: "sales-trust", page: { ...PAGE, script: "root_element.textContent = 'v2';" } });
		fromPage({ op: "call", id: 4, method: "sales_feed", args: {} });
		await settle();
		expect(askUser).toHaveBeenCalledTimes(3);

		// And so does another page.
		frame.dispose();
		mountFrame({ pageName: "costs-trust" });
		fromPage({ op: "call", id: 5, method: "sales_feed", args: {} });
		await settle();
		expect(askUser).toHaveBeenCalledTimes(4);
	});

	it("never trusts a dotted method for the page, even when told to", async () => {
		askUser.mockResolvedValue("page");
		mountFrame({ pageName: "sales-dotted" });
		for (const id of [1, 2]) {
			fromPage({ op: "call", id, method: "frappe.desk.form.save.savedocs", args: { doc: "{}", action: "Save" } });
			await settle();
		}
		expect(askUser).toHaveBeenCalledTimes(2);
		expect(askUser.mock.calls[0][0].trustable).toBe(false);
	});

	it("refuses a method the user said no to, without asking again, for this version of the page", async () => {
		askUser.mockResolvedValue(false);
		mountFrame({ pageName: "sales-denied" });
		fromPage({ op: "call", id: 1, method: "sales_feed", args: {} });
		await settle();
		fromPage({ op: "call", id: 2, method: "sales_feed", args: {} });
		await settle();
		expect(askUser).toHaveBeenCalledOnce();
		expect(reply(2)).toMatchObject({ ok: false, error: { message: "The user did not allow this." } });
		frame.dispose();
		mountFrame({ pageName: "sales-denied", page: { ...PAGE, script: "// v2" } });
		fromPage({ op: "call", id: 3, method: "sales_feed", args: {} });
		await settle();
		expect(askUser).toHaveBeenCalledTimes(2);
	});

	it("lets at most five calls wait for the user, and refuses the rest", async () => {
		askUser.mockReturnValue(new Promise(() => {}));
		mountFrame();
		for (let id = 1; id <= 7; id++) fromPage({ op: "call", id, method: `feed_${id}`, args: {} });
		await settle();
		expect(askUser).toHaveBeenCalledTimes(5);
		expect(reply(6)).toMatchObject({ ok: false, error: { message: "Too many requests are waiting for the user." } });
		expect(reply(7).ok).toBe(false);
	});

	it("runs at most eight reads at once", async () => {
		const finishers = [];
		transport.get.mockImplementation(() => new Promise((resolve) => finishers.push(resolve)));
		mountFrame();
		for (let id = 1; id <= 10; id++) fromPage({ op: "call", id, method: "frappe.client.get_count", args: {}, type: "GET" });
		await settle();
		expect(transport.get).toHaveBeenCalledTimes(8);
		finishers[0](1);
		await settle();
		expect(transport.get).toHaveBeenCalledTimes(9);
	});

	it("sends a save of top-level fields as set_value of exactly those fields, shown before and after", async () => {
		const current = { doctype: "ToDo", name: "TD-1", docstatus: 0, owner: "a@x.com", status: "Open", priority: "High" };
		transport.get.mockResolvedValueOnce(current);
		mountFrame();
		fromPage({ op: "call", id: 1, method: "frappe.client.save", args: { doc: { doctype: "ToDo", name: "TD-1", status: "Closed", priority: "High" } } });
		await settle();
		expect(transport.get).toHaveBeenCalledWith("frappe.client.get", { doctype: "ToDo", name: "TD-1" });
		const request = askUser.mock.calls[0][0];
		expect(request.message).toBe("This page wants to change these fields on ToDo TD-1.");
		expect(request.fields).toEqual([{ name: "status", value: "Closed", before: "Open", status: "changed" }]);
		// Nothing else on the record is written: not owner, not priority, not fields the user can't read.
		expect(transport.post).toHaveBeenCalledWith("frappe.client.set_value", {
			doctype: "ToDo",
			name: "TD-1",
			fieldname: { status: "Closed" },
		});
	});

	it("keeps a whole-record save for a change to a child table, merged with the record as it is", async () => {
		const current = { doctype: "ToDo", name: "TD-1", docstatus: 0, owner: "a@x.com", status: "Open", items: [{ qty: 1 }] };
		transport.get.mockResolvedValueOnce(current);
		mountFrame();
		fromPage({ op: "call", id: 1, method: "frappe.client.save", args: { doc: { doctype: "ToDo", name: "TD-1", items: [{ qty: 2 }] } } });
		await settle();
		expect(transport.post).toHaveBeenCalledWith("frappe.client.save", { doc: { ...current, items: [{ qty: 2 }] } });
	});

	it("sends nothing for a save that changes nothing, and answers with the record", async () => {
		const current = { doctype: "ToDo", name: "TD-1", docstatus: 0, status: "Open" };
		transport.get.mockResolvedValueOnce(current);
		mountFrame();
		fromPage({ op: "call", id: 1, method: "frappe.client.save", args: { doc: { doctype: "ToDo", name: "TD-1", status: "Open" } } });
		await settle();
		expect(askUser).not.toHaveBeenCalled();
		expect(transport.post).not.toHaveBeenCalled();
		expect(reply(1)).toMatchObject({ ok: true, message: current });
	});

	it("refuses a save when it cannot read the record first", async () => {
		transport.get.mockRejectedValueOnce(new Error("No permission"));
		mountFrame();
		fromPage({ op: "call", id: 1, method: "frappe.client.save", args: { doc: { doctype: "ToDo", name: "TD-2" } } });
		await settle();
		expect(askUser).not.toHaveBeenCalled();
		expect(reply(1)).toMatchObject({ ok: false, error: { message: "This request is not allowed." } });
	});

	it("refuses a save that sends an owner other than the record's", async () => {
		transport.get.mockResolvedValueOnce({ doctype: "ToDo", name: "TD-1", docstatus: 0, owner: "a@x.com" });
		mountFrame();
		fromPage({ op: "call", id: 1, method: "frappe.client.save", args: { doc: { doctype: "ToDo", name: "TD-1", owner: "b@x.com" } } });
		await settle();
		expect(askUser).not.toHaveBeenCalled();
		expect(transport.post).not.toHaveBeenCalled();
	});

	it("refuses a save that would change the record's docstatus, asking nothing", async () => {
		transport.get.mockResolvedValueOnce({ doctype: "ToDo", name: "TD-1", docstatus: 1 });
		mountFrame();
		fromPage({ op: "call", id: 1, method: "frappe.client.save", args: { doc: { doctype: "ToDo", name: "TD-1", docstatus: 0 } } });
		await settle();
		expect(askUser).not.toHaveBeenCalled();
		expect(transport.post).not.toHaveBeenCalled();
	});

	it("says the page could not start when its runtime never loaded, and answers at once after", async () => {
		// The frame runtime is a separate /assets file; a 404 or a dropped request leaves the page's
		// own markup on screen with nothing to run it.
		vi.useFakeTimers();
		const onError = vi.fn();
		mountFrame({ onError });
		frame.element.dispatchEvent(new Event("load"));
		await vi.advanceTimersByTimeAsync(5000);
		expect(onError).toHaveBeenCalledWith(expect.stringContaining("could not start"));
		const started = Date.now();
		await expect(frame.capture()).rejects.toThrow(/could not start/);
		await expect(frame.snapshot()).rejects.toThrow(/could not start/);
		expect(Date.now() - started).toBeLessThan(1000);
		expect(replies.find((r) => r.op === "capture")).toBeUndefined();
		vi.useRealTimers();
	});

	it("reports nothing when the runtime says hello before the frame finishes loading", async () => {
		vi.useFakeTimers();
		const onError = vi.fn();
		mountFrame({ onError });
		fromPage({ op: "hello" });
		frame.element.dispatchEvent(new Event("load"));
		await vi.advanceTimersByTimeAsync(5000);
		expect(onError).not.toHaveBeenCalled();
		vi.useRealTimers();
	});

	it("draws the picture in the frame and takes back only a JPEG, with the page's text", async () => {
		mountFrame();
		fromPage({ op: "ready" });
		const shot = frame.capture({ scale: 1, quality: 80 });
		await vi.waitFor(() => expect(replies.find((r) => r.op === "capture")).toBeDefined());
		const { id } = replies.find((r) => r.op === "capture");
		const buffer = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2]).buffer;
		fromPage({ op: "capture_result", id, buffer, type: "image/jpeg", width: 10, height: 20, text: "Sales 70,29,354" });
		const result = await shot;
		expect(result.blob.type).toBe("image/jpeg");
		expect(result).toMatchObject({ width: 10, height: 20, text: "Sales 70,29,354" });
	});

	it("passes on the page's own size beside a scaled picture's, bounded", async () => {
		mountFrame();
		fromPage({ op: "ready" });
		const shot = frame.capture({ scale: 1.5, quality: 80 });
		await vi.waitFor(() => expect(replies.find((r) => r.op === "capture")).toBeDefined());
		const { id } = replies.find((r) => r.op === "capture");
		const buffer = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2]).buffer;
		fromPage({ op: "capture_result", id, buffer, type: "image/jpeg", width: 983, height: 7680, page_width: 1280, page_height: 1e12 });
		expect(await shot).toMatchObject({ width: 983, height: 7680, page_width: 1280, page_height: 1000000 });
	});

	it("refuses anything from the frame that is not a JPEG, and keeps the page's text when it can't draw", async () => {
		mountFrame();
		fromPage({ op: "ready" });
		const first = frame.capture();
		await vi.waitFor(() => expect(replies.filter((r) => r.op === "capture")).toHaveLength(1));
		const ask1 = replies.filter((r) => r.op === "capture")[0];
		fromPage({ op: "capture_result", id: ask1.id, buffer: new Uint8Array([0x3c, 0x73, 0x76, 0x67, 0x3e]).buffer, type: "image/jpeg", text: "x" });
		await expect(first).rejects.toThrow(/no picture/);

		const second = frame.capture();
		await vi.waitFor(() => expect(replies.filter((r) => r.op === "capture")).toHaveLength(2));
		const ask2 = replies.filter((r) => r.op === "capture")[1];
		fromPage({ op: "capture_result", id: ask2.id, error: "tainted", text: "Sales 70,29,354" });
		await expect(second).rejects.toMatchObject({ message: "This browser can't capture the page.", text: "Sales 70,29,354" });
	});

	it("sends set_value the fieldname object it described, not the string the page sent", async () => {
		mountFrame();
		fromPage({
			op: "call",
			id: 1,
			method: "frappe.client.set_value",
			args: { doctype: "ToDo", name: "T1", fieldname: '{"description":"x","allocated_to":"a@x.com"}' },
		});
		await settle();
		expect(askUser.mock.calls[0][0].fields).toEqual([
			{ name: "description", value: "x" },
			{ name: "allocated_to", value: "a@x.com" },
		]);
		expect(transport.post).toHaveBeenCalledWith("frappe.client.set_value", {
			doctype: "ToDo",
			name: "T1",
			fieldname: { description: "x", allocated_to: "a@x.com" },
		});
	});

	it("never trusts a record write for the page, even when the user says so", async () => {
		askUser.mockResolvedValue("page");
		mountFrame({ pageName: "sales-writes" });
		const args = { doctype: "ToDo", name: "TD-1", fieldname: "status", value: "Closed" };
		fromPage({ op: "call", id: 1, method: "frappe.client.set_value", args });
		await settle();
		fromPage({ op: "call", id: 2, method: "frappe.client.set_value", args });
		await settle();
		expect(askUser).toHaveBeenCalledTimes(2);
		expect(askUser.mock.calls[0][0].trustable).toBe(false);
	});

	it("lists the fields a change sets, and sends exactly the payload it described", async () => {
		mountFrame();
		const doc = { doctype: "ToDo", description: "Call Blue Harbor", priority: "High", allocated_to: "a@x.com" };
		fromPage({ op: "call", id: 1, method: "frappe.client.insert", args: { doc } });
		await settle();
		const request = askUser.mock.calls[0][0];
		expect(request.message).toBe("This page wants to create a new ToDo with these fields.");
		expect(request.fields).toEqual([
			{ name: "description", value: "Call Blue Harbor" },
			{ name: "priority", value: "High" },
			{ name: "allocated_to", value: "a@x.com" },
		]);
		expect(request.trustable).toBe(false);
		expect(transport.post).toHaveBeenCalledWith("frappe.client.insert", { doc });
	});

	it("sends the payload the user saw, even if the page's copy changes while they decide", async () => {
		let decide;
		askUser.mockReturnValue(new Promise((resolve) => (decide = resolve)));
		mountFrame();
		const args = { doctype: "ToDo", name: "TD-1", fieldname: "status", value: "Closed" };
		fromPage({ op: "call", id: 1, method: "frappe.client.set_value", args });
		await settle();
		// postMessage gives the host its own copy; the host copies again before it asks.
		args.value = "Cancelled";
		decide("once");
		await settle();
		expect(askUser.mock.calls[0][0].fields).toEqual([{ name: "status", value: "Closed" }]);
		expect(transport.post).toHaveBeenCalledWith("frappe.client.set_value", {
			doctype: "ToDo",
			name: "TD-1",
			fieldname: { status: "Closed" },
		});
	});

	it("refuses a write whose doctype or name disagrees with its doc, asking nothing", async () => {
		mountFrame();
		const doc = { doctype: "ToDo", name: "TD-1", status: "Closed" };
		fromPage({ op: "call", id: 1, method: "frappe.client.save", args: { doc, doctype: "Note" } });
		fromPage({ op: "call", id: 2, method: "frappe.client.save", args: { doc, name: "TD-2" } });
		fromPage({ op: "call", id: 3, method: "frappe.client.insert", args: { doc: { status: "x" } } });
		await settle();
		expect(askUser).not.toHaveBeenCalled();
		expect(transport.post).not.toHaveBeenCalled();
		for (const id of [1, 2, 3]) expect(reply(id)).toMatchObject({ ok: false, error: { message: "This request is not allowed." } });
	});

	it("sends nothing when the user does not allow a change", async () => {
		askUser.mockResolvedValue(false);
		mountFrame();
		fromPage({ op: "call", id: 1, method: "frappe.client.delete", args: { doctype: "ToDo", name: "TD-1" } });
		await settle();
		expect(askUser.mock.calls[0][0].message).toBe("This page wants to delete ToDo TD-1.");
		expect(transport.post).not.toHaveBeenCalled();
		expect(transport.get).not.toHaveBeenCalled();
		expect(frame.errors[0]).toMatch(/did not allow/);
	});

	it("does not turn a refused allowlisted read into a change", async () => {
		transport.get.mockRejectedValue(Object.assign(new Error("Not permitted"), { status: 403 }));
		mountFrame();
		fromPage({ op: "call", id: 1, method: "frappe.client.get_list", args: {}, type: "GET" });
		await settle();
		expect(askUser).not.toHaveBeenCalled();
		expect(reply(1)).toMatchObject({ ok: false, error: { message: "Not permitted", status: 403 } });
	});

	it("refuses a malformed call and an unknown request, sending nothing", async () => {
		mountFrame();
		fromPage({ op: "call", id: 1, method: "../../api/method/logout", args: {} });
		fromPage({ op: "call", id: 2, method: "frappe.client.get_list", args: ["x"] });
		fromPage({ op: "call", id: 3, method: "frappe.client.get_list", args: {}, type: "PUT" });
		fromPage({ op: "eval", id: 4, code: "alert(1)" });
		await settle();
		expect(transport.get).not.toHaveBeenCalled();
		expect(transport.post).not.toHaveBeenCalled();
		expect(reply(1).ok).toBe(false);
		expect(reply(2).ok).toBe(false);
		expect(reply(3).ok).toBe(false);
		expect(reply(4)).toBeUndefined();
	});

	it("keeps what went wrong while the page ran", async () => {
		const onError = vi.fn();
		mountFrame({ onError });
		fromPage({ op: "error", message: "x is not defined" });
		transport.get.mockRejectedValue(Object.assign(new Error("No permission"), { status: 403 }));
		fromPage({ op: "call", id: 1, method: "frappe.client.get_list", args: {}, type: "GET" });
		await settle();
		expect(frame.errors).toEqual(["x is not defined", "frappe.client.get_list failed (HTTP 403): No permission"]);
		expect(onError).toHaveBeenCalledTimes(2);
	});

	it("notes no error for a refusal fac.list answers with null, and still replies with it", async () => {
		const onError = vi.fn();
		mountFrame({ onError });
		// The server answers 403 when the viewer's roles cannot read the doctype fac.list asks for.
		transport.get.mockRejectedValue(Object.assign(new Error("No permission"), { status: 403 }));
		fromPage({ op: "call", id: 1, method: "frappe.client.get_list", args: {}, type: "GET", quiet_refusal: true });
		await settle();
		expect(reply(1)).toMatchObject({ ok: false, error: { status: 403 } });
		expect(frame.errors).toEqual([]);
		expect(onError).not.toHaveBeenCalled();
	});

	it("still notes fac.list's other failures", async () => {
		mountFrame();
		transport.get.mockRejectedValue(Object.assign(new Error("Unknown column"), { status: 417 }));
		fromPage({ op: "call", id: 1, method: "frappe.client.get_list", args: {}, type: "GET", quiet_refusal: true });
		await settle();
		expect(frame.errors).toEqual(["frappe.client.get_list failed (HTTP 417): Unknown column"]);
	});

	it("snapshots only once the script has run and its calls are back", async () => {
		vi.useFakeTimers();
		try {
			let finish;
			transport.get.mockReturnValue(new Promise((resolve) => (finish = resolve)));
			mountFrame();
			const snap = frame.snapshot();
			await vi.advanceTimersByTimeAsync(1000);
			expect(replies.find((r) => r.op === "snapshot")).toBeUndefined();
			fromPage({ op: "ready" });
			fromPage({ op: "call", id: 1, method: "frappe.client.get_list", args: {}, type: "GET" });
			await vi.advanceTimersByTimeAsync(1000);
			// The figures the script fetched are still on their way.
			expect(replies.find((r) => r.op === "snapshot")).toBeUndefined();
			finish([]);
			await vi.advanceTimersByTimeAsync(400);
			const ask = replies.find((r) => r.op === "snapshot");
			expect(ask).toBeDefined();
			fromPage({ op: "snapshot_result", id: ask.id, html: "<div>x</div>", wide: false });
			await expect(snap).resolves.toEqual({ html: "<div>x</div>", wide: false });
		} finally {
			vi.useRealTimers();
		}
	});

	it("rejects a snapshot that is not markup", async () => {
		mountFrame();
		fromPage({ op: "ready" });
		const snap = frame.snapshot();
		await vi.waitFor(() => expect(replies.find((r) => r.op === "snapshot")).toBeDefined());
		const { id } = replies.find((r) => r.op === "snapshot");
		fromPage({ op: "snapshot_result", id, html: { toString: () => "<b>x</b>" } });
		await expect(snap).rejects.toThrow(/nothing to print/);
	});

	it("returns the rendered markup for Download PDF", async () => {
		mountFrame();
		fromPage({ op: "ready" });
		const snap = frame.snapshot();
		await vi.waitFor(() => expect(replies.find((r) => r.op === "snapshot")).toBeDefined());
		const { id } = replies.find((r) => r.op === "snapshot");
		fromPage({ op: "snapshot_result", id, html: '<div class="fac-page-root">₹70,29,354</div>', wide: false });
		await expect(snap).resolves.toEqual({ html: '<div class="fac-page-root">₹70,29,354</div>', wide: false });
	});

	it("stops listening once disposed", async () => {
		mountFrame();
		frame.dispose();
		fromPage({ op: "call", id: 1, method: "frappe.client.get_list", args: {}, type: "GET" });
		await settle();
		expect(transport.get).not.toHaveBeenCalled();
	});
});

describe("readCall", () => {
	it("accepts a dotted method, plain args and GET, POST or no type", () => {
		expect(readCall({ id: 1, method: "a.b_c.d", args: { x: [1] } })).toEqual({
			id: 1,
			method: "a.b_c.d",
			args: { x: [1] },
			type: undefined,
			quietRefusal: false,
		});
		expect(readCall({ id: 3, method: "a.b", quiet_refusal: true }).quietRefusal).toBe(true);
		expect(readCall({ id: 4, method: "a.b", quiet_refusal: "yes" }).quietRefusal).toBe(false);
		expect(readCall({ id: 2, method: "a.b", type: "POST" }).type).toBe("POST");
	});

	it("refuses anything else", () => {
		expect(readCall({ id: 0, method: "a.b" })).toBe(null);
		expect(readCall({ id: 1, method: "a/b" })).toBe(null);
		expect(readCall({ id: 1, method: "a.b", args: new Date() })).toBe(null);
		expect(readCall({ id: 1, method: "a.b", args: { big: "x".repeat(1024 * 1024 + 1) } })).toBe(null);
	});
});

describe("fetchTransport", () => {
	afterEach(() => vi.unstubAllGlobals());

	it("sends a read as GET with JSON-encoded args, and a change as POST with the CSRF token", async () => {
		const fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ message: 7 }) }));
		vi.stubGlobal("fetch", fetchMock);
		const t = fetchTransport(() => "csrf-1");
		expect(await t.get("frappe.client.get_count", { doctype: "ToDo", filters: { status: "Open" } })).toBe(7);
		const [url, init] = fetchMock.mock.calls[0];
		expect(url).toBe("/api/method/frappe.client.get_count?doctype=ToDo&filters=%7B%22status%22%3A%22Open%22%7D");
		expect(init.method).toBe("GET");
		await t.post("frappe.client.insert", { doc: {} });
		expect(fetchMock.mock.calls[1][1]).toMatchObject({
			method: "POST",
			headers: expect.objectContaining({ "X-Frappe-CSRF-Token": "csrf-1" }),
		});
	});

	it("keeps the method name one path segment", async () => {
		const fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ message: 1 }) }));
		vi.stubGlobal("fetch", fetchMock);
		await fetchTransport(() => "").post("a/../b?cmd=x", {});
		expect(fetchMock.mock.calls[0][0]).toBe("/api/method/a%2F..%2Fb%3Fcmd%3Dx");
	});

	it("rejects with Frappe's message and the HTTP status", async () => {
		const body = { exc: "x", _server_messages: JSON.stringify([JSON.stringify({ message: "<b>Not permitted</b>" })]) };
		vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 403, json: async () => body })));
		await expect(fetchTransport(() => "").get("a.b", {})).rejects.toMatchObject({ message: "Not permitted", status: 403 });
	});

	it("never leaves a tag from a message's markup, closed or not", async () => {
		const message = "<b>Denied</b><img src=x onerror=alert(1)//";
		const body = { exc: "x", _server_messages: JSON.stringify([JSON.stringify({ message })]) };
		vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 417, json: async () => body })));
		const error = await fetchTransport(() => "").get("a.b", {}).catch((e) => e);
		expect(error.message).toBe("Denied");
	});
});

describe("PAGE_READ_METHODS", () => {
	it("lets a page check which reports its viewer may run without asking", () => {
		expect(PAGE_READ_METHODS.has("frappe_assistant_core.api.fac_page.report_access")).toBe(true);
	});
});

describe("PAGE_READ_METHODS for page tools", () => {
	it("lets a page check whether its viewer may change a record without asking", () => {
		expect(PAGE_READ_METHODS.has("frappe.client.has_permission")).toBe(true);
	});
});

describe("PAGE_READ_METHODS for the viewer's roles", () => {
	it("lets a page read the viewer's own roles without asking", () => {
		expect(PAGE_READ_METHODS.has("frappe_assistant_core.api.fac_page.my_roles")).toBe(true);
	});
});

describe("Present mode through the frame", () => {
	it("asks the frame to present and takes back its state", async () => {
		mountFrame();
		fromPage({ op: "ready" });
		const started = frame.present("start");
		await vi.waitFor(() => expect(replies.find((r) => r.op === "present")).toBeDefined());
		const { id, command } = replies.find((r) => r.op === "present");
		expect(command).toBe("start");
		fromPage({ op: "present_result", id, state: { index: 0, count: 2, titles: ["Company", "Finance"] } });
		expect(await started).toEqual({ index: 0, count: 2, titles: ["Company", "Finance"] });
	});

	it("refuses a state the frame should never send", async () => {
		mountFrame();
		fromPage({ op: "ready" });
		const started = frame.present("start");
		await vi.waitFor(() => expect(replies.find((r) => r.op === "present")).toBeDefined());
		const { id } = replies.find((r) => r.op === "present");
		fromPage({ op: "present_result", id, state: { index: 0, count: 10000, titles: [] } });
		await expect(started).rejects.toThrow();
	});

	it("passes on only the presenting keys", () => {
		const onPresentKey = vi.fn();
		mountFrame({ onPresentKey });
		fromPage({ op: "present_key", key: "next" });
		fromPage({ op: "present_key", key: "rm -rf" });
		expect(onPresentKey.mock.calls).toEqual([["next"]]);
	});

	it("gives up when the frame never answers", async () => {
		vi.useFakeTimers();
		mountFrame();
		fromPage({ op: "ready" });
		const started = frame.present("start");
		const outcome = expect(started).rejects.toThrow();
		await vi.advanceTimersByTimeAsync(3500);
		await outcome;
		vi.useRealTimers();
	});
});

describe("Desk's theme through the frame", () => {
	it("tells the page a new theme, only ever dark or light", () => {
		mountFrame();
		fromPage({ op: "ready" });
		frame.setTheme("dark");
		frame.setTheme("solarized");
		expect(replies.filter((r) => r.op === "theme").map((r) => r.theme)).toEqual(["dark", "light"]);
	});

	it("builds the frame in the theme it is given", () => {
		mountFrame({ theme: "dark" });
		expect(frame.element.srcdoc).toMatch(/data-theme=(&quot;|")dark/);
	});

	it("sends a theme changed before the page was ready once it is", () => {
		mountFrame({ theme: "light" });
		frame.setTheme("dark");
		replies.length = 0;
		fromPage({ op: "ready" });
		expect(replies.filter((r) => r.op === "theme").map((r) => r.theme)).toEqual(["dark"]);
	});
});

describe("Test steps through the frame", () => {
	const sent = (op) => replies.find((r) => r.op === op);
	const step = { action: "click", selector: "#go" };

	async function actWith(result) {
		mountFrame();
		fromPage({ op: "ready" });
		const done = frame.act(step);
		await vi.waitFor(() => expect(sent("act")).toBeDefined());
		fromPage({ op: "act_result", id: sent("act").id, ...result });
		return done;
	}

	it("sends the step to the page and resolves with its result", async () => {
		mountFrame();
		fromPage({ op: "ready" });
		const done = frame.act(step);
		await vi.waitFor(() => expect(sent("act")).toBeDefined());
		expect(sent("act").step).toEqual(step);
		fromPage({ op: "act_result", id: sent("act").id, found: true });
		expect(await done).toEqual({ found: true });
	});

	it("passes on a hidden or errored result", async () => {
		expect(await actWith({ found: false, hidden: true })).toEqual({ found: false, hidden: true });
		frame.dispose();
		expect(await actWith({ found: false, error: "bad selector" })).toEqual({ found: false, error: "bad selector" });
	});

	it.each([
		["found is not a boolean", { found: "yes" }],
		["found is missing", {}],
		["hidden is false", { found: false, hidden: false }],
		["error is not a string", { found: false, error: { a: 1 } }],
	])("rejects an act result when %s", async (_name, result) => {
		await expect(actWith(result)).rejects.toThrow();
	});

	it("cuts a long error short", async () => {
		const result = await actWith({ found: false, error: "x".repeat(5000) });
		expect(result.error.length).toBeLessThanOrEqual(500);
	});

	it("does not wait for idle after the reply", async () => {
		mountFrame();
		// Never ready: whenIdle would wait out its whole cap.
		const done = frame.act(step);
		await vi.waitFor(() => expect(sent("act")).toBeDefined());
		fromPage({ op: "act_result", id: sent("act").id, found: true });
		expect(await done).toEqual({ found: true });
	});

	it("resolves text, at most 8000 characters", async () => {
		mountFrame();
		fromPage({ op: "ready" });
		const done = frame.text();
		await vi.waitFor(() => expect(sent("text")).toBeDefined());
		fromPage({ op: "text_result", id: sent("text").id, text: "a".repeat(9000) });
		expect((await done).length).toBe(8000);
	});

	it("gives an empty string for a malformed text result", async () => {
		mountFrame();
		fromPage({ op: "ready" });
		const done = frame.text();
		await vi.waitFor(() => expect(sent("text")).toBeDefined());
		fromPage({ op: "text_result", id: sent("text").id, text: 5 });
		expect(await done).toBe("");
	});

	it("whenIdle resolves only after an in-flight call replies", async () => {
		let release;
		transport.get = vi.fn(() => new Promise((resolve) => (release = resolve)));
		mountFrame();
		fromPage({ op: "ready" });
		fromPage({ op: "call", id: 1, method: "frappe.client.get_list", args: {}, type: "GET" });
		await vi.waitFor(() => expect(release).toBeDefined());
		let idle = false;
		const waiting = frame.whenIdle().then(() => (idle = true));
		await new Promise((resolve) => setTimeout(resolve, 450));
		expect(idle).toBe(false);
		release([]);
		await waiting;
		expect(idle).toBe(true);
	});
});

describe("opening a record from the page", () => {
	let open;
	const setActivation = (value) => Object.defineProperty(navigator, "userActivation", { value, configurable: true });

	beforeEach(() => {
		open = vi.spyOn(window, "open").mockImplementation(() => null);
		// A click in the page's frame gives the host transient activation; the browser reports it here.
		setActivation({ isActive: true });
		vi.useFakeTimers({ toFake: ["Date"] });
		mountFrame();
		// The same click focuses the page's frame, which this document sees as its iframe element.
		document.body.append(frame.element);
		frame.element.focus();
	});

	afterEach(() => {
		delete navigator.userActivation;
		vi.useRealTimers();
	});

	it("is focused on the page's frame for the tests below", () => {
		expect(document.activeElement).toBe(frame.element);
	});

	it("opens a valid record in a new tab when the page asks", () => {
		fromPage({ op: "open", doctype: "Sales Order", name: "SAL-ORD-1" });
		expect(open).toHaveBeenCalledWith("/app/sales-order/SAL-ORD-1", "_blank", "noopener");
	});

	it("opens it when the browser offers no activation state", () => {
		delete navigator.userActivation;
		fromPage({ op: "open", doctype: "Sales Order", name: "SAL-ORD-1" });
		expect(open).toHaveBeenCalledTimes(1);
	});

	it("ignores open while focus is in the host, not the page's frame", () => {
		// Typing in the chat's composer gives the host activation while focus stays in its document.
		const composer = document.createElement("textarea");
		document.body.append(composer);
		composer.focus();
		fromPage({ op: "open", doctype: "Sales Order", name: "SAL-ORD-1" });
		expect(open).not.toHaveBeenCalled();
	});

	it("opens for a frame inside a shadow root, as the frame's root reports focus there", () => {
		// The Desk widget renders the SPA components in a shadow root: document.activeElement is its host.
		const shadowHost = document.createElement("div");
		document.body.append(shadowHost);
		shadowHost.attachShadow({ mode: "open" }).append(frame.element);
		frame.element.focus();
		fromPage({ op: "open", doctype: "Sales Order", name: "SAL-ORD-1" });
		expect(open).toHaveBeenCalledTimes(1);
	});

	it("opens at most one record a second", () => {
		// A page script that asks in a loop during the activation one click gives.
		for (let i = 0; i < 5; i++) fromPage({ op: "open", doctype: "Item", name: `A-${i}` });
		expect(open).toHaveBeenCalledTimes(1);
		vi.advanceTimersByTime(999);
		fromPage({ op: "open", doctype: "Item", name: "B" });
		expect(open).toHaveBeenCalledTimes(1);
		vi.advanceTimersByTime(1);
		fromPage({ op: "open", doctype: "Item", name: "C" });
		expect(open).toHaveBeenCalledTimes(2);
	});

	it("encodes the record's name", () => {
		fromPage({ op: "open", doctype: "Work Order", name: "MFG/WO?1#x" });
		expect(open).toHaveBeenCalledWith("/app/work-order/MFG%2FWO%3F1%23x", "_blank", "noopener");
	});

	it("ignores open for an invalid target", () => {
		for (const [doctype, name] of [["../app", "x"], ["Item;", "x"], ["Item", ""], ["Item", ".."], ["Item", { a: 1 }], [null, "x"], ["Item", "x".repeat(141)]]) {
			fromPage({ op: "open", doctype, name });
		}
		expect(open).not.toHaveBeenCalled();
	});

	it("ignores open without user activation", () => {
		setActivation({ isActive: false });
		for (let i = 0; i < 5; i++) fromPage({ op: "open", doctype: "Item", name: `A-${i}` });
		expect(open).not.toHaveBeenCalled();
	});

	it("ignores open from any window but the page's", () => {
		fromPage({ op: "open", doctype: "Item", name: "A" }, other);
		fromPage({ op: "open", doctype: "Item", name: "A" }, window);
		expect(open).not.toHaveBeenCalled();
	});
});

describe("createPageFrame with a marketplace manifest", () => {
	// A marketplace page is served with the manifest its admin approved at install.
	const MANIFEST = {
		reads: ["Task"],
		writes: [{ method: "set_value", doctype: "Task", fields: ["status"] }],
	};
	const mountDeclared = () => mountFrame({ page: { ...PAGE, manifest: MANIFEST } });

	it("runs a declared write with no prompt", async () => {
		mountDeclared();
		const args = { doctype: "Task", name: "T-1", fieldname: "status", value: "Completed" };
		fromPage({ op: "call", id: 1, method: "frappe.client.set_value", args, type: "POST" });
		await settle();
		expect(askUser).not.toHaveBeenCalled();
		expect(transport.post).toHaveBeenCalledWith("frappe.client.set_value", {
			doctype: "Task",
			name: "T-1",
			fieldname: { status: "Completed" },
		});
		expect(reply(1).ok).toBe(true);
	});

	it("refuses an undeclared write without asking or sending it", async () => {
		mountDeclared();
		const args = { doc: { doctype: "Task", name: "T-1", owner: "x@example.invalid" } };
		fromPage({ op: "call", id: 1, method: "frappe.client.insert", args, type: "POST" });
		await settle();
		expect(askUser).not.toHaveBeenCalled();
		expect(transport.post).not.toHaveBeenCalled();
		expect(reply(1).ok).toBe(false);
	});

	it("refuses an undeclared method without asking", async () => {
		mountDeclared();
		fromPage({ op: "call", id: 1, method: "sales_feed", args: { months: 6 }, type: "GET" });
		await settle();
		expect(askUser).not.toHaveBeenCalled();
		expect(sentGets()).toEqual([]);
		expect(reply(1).ok).toBe(false);
	});

	it("refuses a read of an undeclared doctype and serves a declared one", async () => {
		mountDeclared();
		fromPage({ op: "call", id: 1, method: "frappe.client.get_list", args: { doctype: "Customer" }, type: "GET" });
		fromPage({ op: "call", id: 2, method: "frappe.client.get_list", args: { doctype: "Task" }, type: "GET" });
		await settle();
		expect(reply(1).ok).toBe(false);
		expect(reply(2).ok).toBe(true);
		expect(sentGets()).toEqual([["frappe.client.get_list", { doctype: "Task" }]]);
	});

	it("turns a declared save of one field into a set_value of that field", async () => {
		transport.get.mockImplementation(async (method) =>
			method === "frappe.client.get" ? { doctype: "Task", name: "T-1", status: "Open", subject: "A" } : [],
		);
		mountDeclared();
		const args = { doc: { doctype: "Task", name: "T-1", status: "Completed", subject: "A" } };
		fromPage({ op: "call", id: 1, method: "frappe.client.save", args, type: "POST" });
		await settle();
		expect(askUser).not.toHaveBeenCalled();
		expect(transport.post).toHaveBeenCalledWith("frappe.client.set_value", {
			doctype: "Task",
			name: "T-1",
			fieldname: { status: "Completed" },
		});
	});

	it("refuses a declared submit that also changes a field", async () => {
		transport.get.mockImplementation(async (method) =>
			method === "frappe.client.get" ? { doctype: "Task", name: "T-1", status: "Open", docstatus: 0 } : [],
		);
		mountFrame({
			page: { ...PAGE, manifest: { reads: [], writes: [{ method: "submit", doctype: "Task", fields: [] }] } },
		});
		const args = { doc: { doctype: "Task", name: "T-1", status: "Cancelled", docstatus: 0 } };
		fromPage({ op: "call", id: 1, method: "frappe.client.submit", args, type: "POST" });
		await settle();
		expect(askUser).not.toHaveBeenCalled();
		expect(transport.post).not.toHaveBeenCalled();
		expect(reply(1).ok).toBe(false);
	});
});
