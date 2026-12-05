import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { facPagesSource } from "./facPagesSource";

// The fac-pages Desk page script, run as Desk runs it, to check its Ask FACO button.
const SOURCE = facPagesSource();
const CAN_USE = "frappe_assistant_core.chat.api.settings.access.can_use_faco";

let frappe;
let deskPage;
let wrapper;

function loadDeskPage(data, { canUse = true, route = ["fac-pages", "review"] } = {}) {
	const main = {
		el: document.createElement("div"),
		empty: () => main,
		append: (...els) => (main.el.append(...els), main),
		find: (selector) => ({ get: () => main.el.querySelector(selector) }),
	};
	document.body.append(main.el);
	deskPage = {
		main,
		set_title: vi.fn(),
		clear_primary_action: vi.fn(),
		set_primary_action: vi.fn(),
		clear_secondary_action: vi.fn(),
		set_secondary_action: vi.fn(),
		clear_menu: vi.fn(),
		add_menu_item: vi.fn(),
	};
	frappe = {
		pages: { "fac-pages": {} },
		ui: { make_app_page: () => deskPage },
		get_route: () => route,
		call: ({ callback }) => callback({ message: data }),
		xcall: vi.fn((method) =>
			method === CAN_USE && canUse !== "error"
				? Promise.resolve({ can_use: canUse })
				: Promise.reject(new Error(`unexpected ${method}`))
		),
		show_alert: vi.fn(),
		create_shadow_element: vi.fn((host, html) => {
			const block = document.createElement("custom-block-abcde");
			block.attachShadow({ mode: "open" }).innerHTML = html;
			host.append(block);
		}),
	};
	const $ = () => ({ text: (message) => Object.assign(document.createElement("p"), { textContent: message }) });
	new Function("frappe", "__", "$", SOURCE)(frappe, (s, args) => (args ? s.replace(/\{(\d)\}/g, (_, i) => args[i]) : s), $);
	wrapper = {};
	frappe.pages["fac-pages"].on_page_load(wrapper);
	frappe.pages["fac-pages"].on_page_show(wrapper);
}

const published = (extra = {}) => ({
	title: "Sales Board",
	html: "<p>Sales</p>",
	style: "",
	script: "",
	draft: false,
	visibility: "Shared",
	...extra,
});

const askButton = () => deskPage.set_primary_action.mock.calls.find(([label]) => label === "Ask FACO");

beforeEach(() => {
	vi.stubGlobal("fetch", vi.fn(() => Promise.resolve({ ok: true, text: () => Promise.resolve("") })));
	vi.stubGlobal("open", vi.fn());
});

afterEach(() => {
	document.body.replaceChildren();
	document.head.querySelectorAll("script").forEach((s) => s.remove());
	vi.unstubAllGlobals();
});

describe("Ask FACO on a FAC Page in Desk", () => {
	it("opens a new chat in a new tab with the page beside it and a draft naming it", async () => {
		loadDeskPage(published());
		await vi.waitFor(() => expect(askButton()).toBeDefined());
		askButton()[1]();
		expect(window.open).toHaveBeenCalledTimes(1);
		const [url, target, features] = window.open.mock.calls[0];
		const parsed = new URL(url, "https://site.test");
		expect(parsed.pathname).toBe("/copilot/chat");
		expect(parsed.searchParams.get("prompt")).toBe("About the page “Sales Board” (review): ");
		expect(parsed.searchParams.get("page")).toBe("review");
		expect(target).toBe("_blank");
		expect(features).toBe("noopener");
	});

	it("is offered on a personal page too", async () => {
		loadDeskPage(published({ visibility: "Only me" }));
		await vi.waitFor(() => expect(askButton()).toBeDefined());
	});

	it("is not offered to someone who cannot use FAC Chat", async () => {
		loadDeskPage(published(), { canUse: false });
		await vi.waitFor(() => expect(frappe.xcall).toHaveBeenCalledWith(CAN_USE, {}, "GET"));
		await new Promise((r) => setTimeout(r));
		expect(askButton()).toBeUndefined();
	});

	it("is not offered when the access check fails", async () => {
		loadDeskPage(published(), { canUse: "error" });
		await vi.waitFor(() => expect(frappe.xcall).toHaveBeenCalledWith(CAN_USE, {}, "GET"));
		await new Promise((r) => setTimeout(r));
		expect(askButton()).toBeUndefined();
	});

	it("is not offered on a draft", async () => {
		loadDeskPage(published({ draft: true }));
		await new Promise((r) => setTimeout(r));
		expect(askButton()).toBeUndefined();
	});

	it("is not added once the user has moved on to another page", async () => {
		let answer;
		loadDeskPage(published());
		frappe.xcall.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
		deskPage.set_primary_action.mockClear();
		frappe.pages["fac-pages"].on_page_show(wrapper);
		const stale = answer;
		frappe.get_route = () => ["fac-pages"];
		frappe.xcall.mockImplementation(() => Promise.resolve([]));
		frappe.pages["fac-pages"].on_page_show(wrapper);
		stale({ can_use: true });
		await new Promise((r) => setTimeout(r));
		expect(askButton()).toBeUndefined();
	});
});
