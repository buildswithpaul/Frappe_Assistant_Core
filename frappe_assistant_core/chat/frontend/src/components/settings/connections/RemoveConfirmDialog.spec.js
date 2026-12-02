import { afterEach, describe, expect, it } from "vitest";
import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { Dialog } from "frappe-ui";
import RemoveConfirmDialog from "./RemoveConfirmDialog.vue";

// Hooks run last-registered first: unmount the dialog, then clear what its portal left behind.
afterEach(() => document.body.replaceChildren());
enableAutoUnmount(afterEach);

// The ⋯ and its open menu as reka renders them: the menu is labelled by its trigger's id, and the
// picked item holds focus when the page opens the dialog.
function openMenu() {
	document.body.insertAdjacentHTML(
		"beforeend",
		'<button id="menu-trigger">⋯</button><div role="menu" aria-labelledby="menu-trigger"><button id="item">Remove</button></div>'
	);
	document.getElementById("item").focus();
	return document.getElementById("menu-trigger");
}

const mountDialog = () =>
	mount(RemoveConfirmDialog, { props: { open: false, title: "Remove this connection?", message: "" }, attachTo: document.body });

describe("RemoveConfirmDialog", () => {
	it("gives focus back to the ⋯ that asked once it has closed", async () => {
		const trigger = openMenu();
		const w = mountDialog();
		await w.setProps({ open: true });
		// The menu closes as the dialog opens: its item is gone when focus has to come back.
		document.querySelector('[role="menu"]').remove();
		await w.setProps({ open: false });
		w.findComponent(Dialog).vm.$emit("after-leave");
		await flushPromises();
		expect(document.activeElement).toBe(trigger);
	});

	it("says Cancel and Remove, and closing it any other way is a Cancel", async () => {
		const w = mountDialog();
		await w.setProps({ open: true });
		await flushPromises();
		document.querySelector('[data-test="confirm-remove"]').click();
		expect(w.emitted("confirm")).toHaveLength(1);
		document.querySelector('[data-test="cancel-remove"]').click();
		w.findComponent(Dialog).vm.$emit("update:open", false);
		expect(w.emitted("cancel")).toHaveLength(2);
	});
});
