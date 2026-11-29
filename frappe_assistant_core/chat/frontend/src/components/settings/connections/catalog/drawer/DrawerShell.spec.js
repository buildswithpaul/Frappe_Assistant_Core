import { afterEach, describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import DrawerShell from "./DrawerShell.vue";

const mountShell = () =>
	mount(DrawerShell, {
		props: { label: "Google Workspace" },
		slots: {
			header: "<h2>Google Workspace</h2>",
			default: '<button data-test="first">First</button><button data-test="last">Last</button>',
		},
		attachTo: document.body,
	});

describe("DrawerShell", () => {
	afterEach(() => {
		document.body.innerHTML = "";
		document.body.style.overflow = "";
	});

	it("is a labelled modal dialog that takes focus", () => {
		const w = mountShell();
		const dialog = w.find('[role="dialog"]');
		expect(dialog.attributes("aria-modal")).toBe("true");
		expect(dialog.attributes("aria-label")).toBe("Google Workspace");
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
});
