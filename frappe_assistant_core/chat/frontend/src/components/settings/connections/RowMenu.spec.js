import { afterEach, describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { nextTick } from "vue";
import RowMenu from "./RowMenu.vue";

const ITEMS = [
	{ key: "toggle", label: "Disable" },
	{ key: "remove", label: "Remove", danger: true },
];

const TRIGGER = '[data-test="row-menu-trigger"]';

function mountMenu(options = {}) {
	return mount(RowMenu, { props: { items: ITEMS, label: "Actions for Acme" }, attachTo: document.body, ...options });
}

describe("RowMenu", () => {
	it("labels the ⋯ button and opens a role=menu of role=menuitem", async () => {
		const w = mountMenu();
		expect(w.find(TRIGGER).attributes("aria-label")).toBe("Actions for Acme");
		expect(w.find(TRIGGER).attributes("aria-expanded")).toBe("false");
		expect(w.find('[role="menu"]').exists()).toBe(false);
		await w.find(TRIGGER).trigger("click");
		expect(w.find(TRIGGER).attributes("aria-expanded")).toBe("true");
		expect(w.findAll('[role="menuitem"]').map((i) => i.text())).toEqual(["Disable", "Remove"]);
		w.unmount();
	});

	it("moves focus with Down and Up, wrapping, starting on the first item", async () => {
		const w = mountMenu();
		await w.find(TRIGGER).trigger("click");
		await nextTick();
		const [first, second] = w.findAll('[role="menuitem"]').map((i) => i.element);
		expect(document.activeElement).toBe(first);
		// A real key press is dispatched on the focused item and bubbles to the menu.
		const press = (key) => new Promise((r) => { document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })); r(nextTick()); });
		await press("ArrowDown");
		expect(document.activeElement).toBe(second);
		await press("ArrowDown");
		expect(document.activeElement).toBe(first);
		await press("ArrowUp");
		expect(document.activeElement).toBe(second);
		w.unmount();
	});

	it("Enter selects the focused item once and closes", async () => {
		const w = mountMenu();
		await w.find(TRIGGER).trigger("click");
		await nextTick();
		await w.findAll('[role="menuitem"]')[1].trigger("keydown", { key: "Enter" });
		expect(w.emitted("select")).toEqual([["remove"]]);
		expect(w.find('[role="menu"]').exists()).toBe(false);
		w.unmount();
	});

	it("a click on an item emits select with its key", async () => {
		const w = mountMenu();
		await w.find(TRIGGER).trigger("click");
		await w.find('[data-test="toggle"]').trigger("click");
		expect(w.emitted("select")).toEqual([["toggle"]]);
		w.unmount();
	});

	it("Escape closes the menu and returns focus to the ⋯ button", async () => {
		const w = mountMenu();
		await w.find(TRIGGER).trigger("click");
		await nextTick();
		await w.findAll('[role="menuitem"]')[0].trigger("keydown", { key: "Escape" });
		expect(w.find('[role="menu"]').exists()).toBe(false);
		expect(document.activeElement).toBe(w.find(TRIGGER).element);
		expect(w.emitted("select")).toBeUndefined();
		w.unmount();
	});

	it("a click outside closes it, and a click inside does not", async () => {
		const w = mountMenu();
		await w.find(TRIGGER).trigger("click");
		await w.find('[role="menu"]').trigger("click");
		expect(w.find('[role="menu"]').exists()).toBe(true);
		document.body.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
		await nextTick();
		expect(w.find('[role="menu"]').exists()).toBe(false);
		w.unmount();
	});

	it("inside a shadow root, the ⋯ click is not outside but a click elsewhere is", async () => {
		// The Desk widget mounts the SPA in a shadow root; there the document sees the host as target.
		const host = document.createElement("div");
		document.body.appendChild(host);
		const mountEl = document.createElement("div");
		host.attachShadow({ mode: "open" }).appendChild(mountEl);
		const elsewhere = document.createElement("div");
		mountEl.parentNode.appendChild(elsewhere);
		const w = mount(RowMenu, { props: { items: ITEMS, label: "Actions" }, attachTo: mountEl });
		const click = (el) => el.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
		click(w.find(TRIGGER).element);
		await nextTick();
		expect(w.find('[role="menu"]').exists()).toBe(true);
		click(elsewhere);
		await nextTick();
		expect(w.find('[role="menu"]').exists()).toBe(false);
		w.unmount();
	});

	it("a disabled menu cannot be opened", async () => {
		const w = mountMenu({ props: { items: ITEMS, label: "Actions", disabled: true } });
		expect(w.find(TRIGGER).attributes("disabled")).toBeDefined();
		w.unmount();
	});

	it("opening one menu closes any other that is open", async () => {
		// Two rows each render a RowMenu; a user opens one, then the other's ⋯.
		const first = mountMenu();
		const second = mountMenu();
		await first.find(TRIGGER).trigger("click");
		expect(first.find('[role="menu"]').exists()).toBe(true);
		await second.find(TRIGGER).trigger("click");
		await nextTick();
		expect(second.find('[role="menu"]').exists()).toBe(true);
		expect(first.find('[role="menu"]').exists()).toBe(false);
		first.unmount();
		second.unmount();
	});
});

describe("RowMenu panel placement", () => {
	afterEach(() => vi.restoreAllMocks());

	// jsdom does no layout: say where the panel would land when it hangs from the trigger's right edge.
	const panelLeftAt = (left) =>
		vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function rect() {
			const flipped = this.classList.contains("row-menu__menu--start");
			return { left: this.classList.contains("row-menu__menu") && !flipped ? left : 24, right: 0, top: 0, bottom: 0, width: 0, height: 0 };
		});

	it("hangs from the trigger's right edge when the panel fits", async () => {
		panelLeftAt(200);
		const w = mountMenu();
		await w.find(TRIGGER).trigger("click");
		await nextTick();
		expect(w.find('[role="menu"]').classes()).not.toContain("row-menu__menu--start");
		w.unmount();
	});

	it("flips to hang from the left when the panel would run off the left edge", async () => {
		panelLeftAt(-120);
		const w = mountMenu();
		await w.find(TRIGGER).trigger("click");
		await nextTick();
		await nextTick();
		expect(w.find('[role="menu"]').classes()).toContain("row-menu__menu--start");
		w.unmount();
	});

	it("forgets the flip the next time it opens", async () => {
		panelLeftAt(-120);
		const w = mountMenu();
		await w.find(TRIGGER).trigger("click");
		await nextTick();
		await nextTick();
		await w.find(TRIGGER).trigger("click");
		vi.restoreAllMocks();
		panelLeftAt(200);
		await w.find(TRIGGER).trigger("click");
		await nextTick();
		await nextTick();
		expect(w.find('[role="menu"]').classes()).not.toContain("row-menu__menu--start");
		w.unmount();
	});
});
