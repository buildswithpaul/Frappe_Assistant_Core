<template>
	<Dialog
		:open="open"
		:title="title"
		:message="message"
		size="md"
		:show-close-button="false"
		@update:open="(value) => !value && emit('cancel')"
		@after-leave="returnFocus"
	>
		<template #actions>
			<div class="remove-dialog__actions">
				<Button variant="subtle" data-test="confirm-dialog-cancel" @click="emit('cancel')">{{ __("Cancel") }}</Button>
				<Button
					variant="solid"
					:theme="destructive ? 'red' : 'gray'"
					data-test="confirm-dialog-confirm"
					@click="emit('confirm')"
				>
					{{ confirmLabel }}
				</Button>
			</div>
		</template>
	</Dialog>
</template>

<script setup>
import { watch } from "vue";
import { Button, Dialog } from "frappe-ui";
import { __ } from "@/utils/i18n";

// The page's one confirmation: removing a connection or a connector group, replacing custom tool
// settings. frappe-ui's Dialog brings the focus trap, Escape and the backdrop, and closing any of
// those ways is a Cancel. Its own ✕ is hidden; Cancel says the same thing in words.
const props = defineProps({
	open: { type: Boolean, default: false },
	title: { type: String, default: "" },
	message: { type: String, default: "" },
	// The action's own word ("Remove", "Replace"), never a bare OK.
	confirmLabel: { type: String, required: true },
	// A confirm that loses something is red; one that only changes a setting is not.
	destructive: { type: Boolean, default: false },
});

const emit = defineEmits(["confirm", "cancel"]);

// Where focus goes back once the dialog has gone. A ⋯ menu's item asks for it, which is gone
// by then, so the menu's trigger stands in (reka labels a menu by its trigger's id). A removed
// row takes its trigger with it, and then nothing is refocused.
let opener = null;
watch(
	() => props.open,
	(open) => {
		if (!open) return;
		const active = document.activeElement;
		const menu = active?.closest?.('[role="menu"]');
		opener = (menu && document.getElementById(menu.getAttribute("aria-labelledby"))) || active;
	},
	{ flush: "sync" }
);

function returnFocus() {
	if (opener?.isConnected) opener.focus();
	opener = null;
}
</script>

<style scoped>
.remove-dialog__actions {
	display: flex;
	justify-content: flex-end;
	gap: var(--ql-space-2);
}
</style>
