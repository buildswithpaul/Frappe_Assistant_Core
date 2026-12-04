import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { createApp, h } from "vue";
import { Badge, Button, Checkbox, Dropdown, portalTargetKey, Switch, TabButtons, TextInput } from "frappe-ui";

import { FUI_SCOPE } from "@/constants/frappeUiScope";
import { installFrappeUiPortal, PORTAL_TARGET_KEY } from "@/plugins/frappeUiPortal";

const PORTAL = "[data-fac-fui-portal]";

let warn;
beforeEach(() => {
	warn = vi.spyOn(console, "warn");
});
afterEach(() => {
	warn.mockRestore();
	document.body.replaceChildren();
});

const vueWarnings = () => warn.mock.calls.filter(([message]) => String(message).includes("[Vue warn]"));

describe("frappe-ui inside the fac-fui scope", () => {
	it("mounts the in-place components without errors", () => {
		const w = mount({
			render: () =>
				h("div", { class: FUI_SCOPE }, [
					h(Button, { variant: "solid", label: "Add", iconLeft: "lucide-plus" }),
					h(Switch, { modelValue: true, label: "Enabled" }),
					h(Badge, { label: "Connected" }),
					h(Checkbox, { modelValue: true, label: "Read only" }),
					h(TabButtons, { modelValue: "browse", options: [{ label: "Browse", value: "browse" }, { label: "Connected", value: "connected" }] }),
					h(TextInput, { modelValue: "", placeholder: "Search apps" }),
				]),
		});
		const scope = w.find(`.${FUI_SCOPE}`);
		expect(scope.find("button").text()).toBe("Add");
		expect(scope.find('button span.lucide-plus[aria-hidden="true"]').exists()).toBe(true);
		expect(scope.find('[role="switch"]').attributes("aria-checked")).toBe("true");
		expect(scope.text()).toContain("Connected");
		expect(scope.find('input[type="checkbox"]').element.checked).toBe(true);
		expect(scope.findAll('[role="radio"]').map((tab) => tab.text())).toEqual(["Browse", "Connected"]);
		expect(scope.find('input[placeholder="Search apps"]').exists()).toBe(true);
		expect(vueWarnings()).toEqual([]);
		w.unmount();
	});

	it("an open Dropdown's menu renders inside the fac-fui portal", async () => {
		// main.js installs the portal on the app before it mounts; global.plugins does the same here.
		const w = mount(Dropdown, {
			props: { open: true, align: "end", options: [{ label: "Disable" }, { label: "Remove" }] },
			global: { plugins: [{ install: installFrappeUiPortal }] },
			attachTo: document.body,
		});
		await flushPromises();
		const items = [...document.querySelectorAll('[role="menuitem"]')];
		expect(items.map((item) => item.textContent.trim())).toEqual(["Disable", "Remove"]);
		for (const item of items) expect(item.closest(`${PORTAL}.${FUI_SCOPE}`)).not.toBeNull();
		w.unmount();
	});

	it("provides the portal under frappe-ui's own key", () => {
		expect(PORTAL_TARGET_KEY).toBe(portalTargetKey);
	});

	it("installing the portal twice keeps one host", () => {
		const first = installFrappeUiPortal(createApp({}));
		const second = installFrappeUiPortal(createApp({}));
		expect(second).toBe(first);
		expect(document.querySelectorAll(PORTAL)).toHaveLength(1);
		expect(first.parentElement).toBe(document.body);
		expect(first.classList.contains(FUI_SCOPE)).toBe(true);
	});
});
