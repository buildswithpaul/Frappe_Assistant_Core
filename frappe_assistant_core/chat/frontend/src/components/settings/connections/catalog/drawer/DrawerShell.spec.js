import { afterEach, describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import DrawerShell from "./DrawerShell.vue";

const mountShell = () =>
	mount(DrawerShell, {
		props: { labelledby: "drawer-title" },
		slots: {
			header: '<h2 id="drawer-title">Google Workspace</h2>',
			default: '<button data-test="first">First</button><button data-test="last">Last</button>',
		},
		attachTo: document.body,
	});

describe("DrawerShell", () => {
	afterEach(() => {
		vi.unstubAllGlobals();
		document.body.innerHTML = "";
		document.body.style.overflow = "";
	});

	it("is a labelled modal dialog that takes focus", () => {
		const w = mountShell();
		const dialog = w.find('[role="dialog"]');
		expect(dialog.attributes("aria-modal")).toBe("true");
		expect(dialog.attributes("aria-labelledby")).toBe("drawer-title");
		expect(document.getElementById("drawer-title").textContent).toBe("Google Workspace");
		expect(dialog.element.contains(document.activeElement)).toBe(true);
	});

	it("keeps Tab inside the drawer at both ends", async () => {
		const w = mountShell();
		const dialog = w.find('[role="dialog"]');
		const close = w.find('[data-test="close"]').element;
		const last = w.find('[data-test="last"]').element;

		last.focus();
		await dialog.trigger("keydown", { key: "Tab" });
		expect(document.activeElement).toBe(close);

		await dialog.trigger("keydown", { key: "Tab", shiftKey: true });
		expect(document.activeElement).toBe(last);
	});

	it("closes on Escape without letting the key reach the page", async () => {
		const w = mountShell();
		const pageEscape = vi.fn();
		document.addEventListener("keydown", pageEscape);
		await w.find('[role="dialog"]').trigger("keydown", { key: "Escape" });
		document.removeEventListener("keydown", pageEscape);
		expect(w.emitted("close")).toHaveLength(1);
		expect(pageEscape).not.toHaveBeenCalled();
	});

	it("still traps Tab and hears Escape once focus has fallen to the body", async () => {
		// A step change unmounts the focused control (Test and add → review), and the
		// browser drops focus to <body>; keys then arrive at the document, not the panel.
		const w = mountShell();
		document.activeElement.blur();
		expect(document.activeElement).toBe(document.body);

		document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
		expect(document.activeElement).toBe(w.find('[data-test="close"]').element);

		document.activeElement.blur();
		document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true }));
		expect(document.activeElement).toBe(w.find('[data-test="last"]').element);

		document.activeElement.blur();
		document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
		expect(w.emitted("close")).toHaveLength(1);
	});

	it("stops listening once closed", () => {
		const w = mountShell();
		w.unmount();
		document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
		expect(w.emitted("close")).toBeUndefined();
	});

	it("closes on the scrim, not on a click inside", async () => {
		const w = mountShell();
		await w.find('[data-test="first"]').trigger("click");
		expect(w.emitted("close")).toBeUndefined();
		await w.find('[data-test="drawer"]').trigger("click");
		expect(w.emitted("close")).toHaveLength(1);
	});

	it("locks the page scroll while open and restores it after", () => {
		document.body.style.overflow = "auto";
		const w = mountShell();
		expect(document.body.style.overflow).toBe("hidden");
		w.unmount();
		expect(document.body.style.overflow).toBe("auto");
	});

	it("sits inside the frappe-ui scope, which the panel's controls are styled by", () => {
		const w = mountShell();
		expect(w.find('[data-test="drawer"]').classes()).toContain("fac-fui");
	});

	describe("motion", () => {
		// The browser reports the user's setting through matchMedia; jsdom has none.
		const preferReducedMotion = (reduce) =>
			vi.stubGlobal("matchMedia", (query) => ({
				matches: reduce && query === "(prefers-reduced-motion: reduce)",
				addEventListener: () => {},
				removeEventListener: () => {},
			}));

		it("the panel slides in unless the user prefers reduced motion", () => {
			preferReducedMotion(false);
			expect(mountShell().find('[data-test="drawer"]').attributes("data-motion")).toBe("slide");
			document.body.innerHTML = "";
			preferReducedMotion(true);
			const w = mountShell();
			expect(w.find('[data-test="drawer"]').attributes("data-motion")).toBe("none");
			// Still a working dialog: only the slide is off.
			expect(w.find('[role="dialog"]').exists()).toBe(true);
		});

		it("slides when the browser cannot say what the user prefers", () => {
			expect(mountShell().find('[data-test="drawer"]').attributes("data-motion")).toBe("slide");
		});
	});
});
