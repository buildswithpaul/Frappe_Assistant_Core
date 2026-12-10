import { afterEach, describe, expect, it, vi } from "vitest";

import { facPagesSource } from "./facPagesSource";

// The fac-pages Desk page script, run as Desk runs it, telling a System Manager who cannot see a page.
const SOURCE = facPagesSource();

const shared = { title: "Review", html: "<p>Review</p>", style: "", script: "", draft: false, visibility: "Shared", runs_in: "realm" };

let main;

function loadDeskPage(data) {
	main = document.createElement("div");
	document.body.append(main);
	const page_main = { empty: () => ((main.innerHTML = ""), page_main), append: (...els) => (main.append(...els), page_main) };
	const frappe = {
		pages: { "fac-pages": {} },
		session: { user: "avery@example.com" },
		csrf_token: "csrf-1",
		ui: { make_app_page: () => ({ main: page_main, set_title: vi.fn(), clear_primary_action: vi.fn(), clear_secondary_action: vi.fn(), set_secondary_action: vi.fn(), clear_menu: vi.fn(), add_menu_item: vi.fn() }) },
		get_route: () => ["fac-pages", "review"],
		call: ({ callback }) => callback({ message: data }),
		xcall: () => Promise.resolve({ can_use: false }),
		create_shadow_element: vi.fn((host, html) => {
			const block = document.createElement("custom-block-abcde");
			host.append(block);
			block.attachShadow({ mode: "open" }).innerHTML = html;
		}),
	};
	const $ = () => ({ text: (message) => Object.assign(document.createElement("p"), { textContent: message }) });
	new Function("frappe", "__", "$", SOURCE)(frappe, (s) => s, $);
	const wrapper = {};
	frappe.pages["fac-pages"].on_page_load(wrapper);
	frappe.pages["fac-pages"].on_page_show(wrapper);
}

const shadowHost = () => main.querySelector("custom-block-abcde");
const notice = () => main.querySelector(".fac-page-access-notice");

afterEach(() => {
	vi.unstubAllGlobals();
	document.body.innerHTML = "";
});

describe("fac-pages Desk page, for whoever is told who cannot see it", () => {
	it("shows each warning above a shared page, as text", async () => {
		vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, text: async () => "" })));
		const warnings = ["Manufacturing User can't read Bin, so what the page reads from it stays empty for them.", "<b>x</b>"];
		loadDeskPage({ ...shared, access_warnings: warnings });
		await vi.waitFor(() => expect(shadowHost()).not.toBeNull());
		expect([...notice().querySelectorAll("li")].map((li) => li.textContent)).toEqual(warnings);
		expect(notice().querySelector("b")).toBeNull();
		expect(notice().compareDocumentPosition(shadowHost()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
	});

	it("folds the warnings under one line, so the page leads the screen", async () => {
		// A tracker shared with four roles carried a notice taller than the page above the fold.
		vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, text: async () => "" })));
		const warnings = ["Sales User can't read Job Card or Work Order.", "Stock User can't read Job Card."];
		loadDeskPage({ ...shared, access_warnings: warnings });
		await vi.waitFor(() => expect(shadowHost()).not.toBeNull());
		expect(notice().tagName).toBe("DETAILS");
		expect(notice().open).toBe(false);
		expect(notice().querySelector("summary").textContent).toBe("Some roles this page is shared with can't see all of it.");
		expect(notice().querySelectorAll("li")).toHaveLength(2);
	});

	it("shows nothing when the page has no warnings", async () => {
		vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, text: async () => "" })));
		loadDeskPage(shared);
		await vi.waitFor(() => expect(shadowHost()).not.toBeNull());
		expect(notice()).toBeNull();
	});
});
