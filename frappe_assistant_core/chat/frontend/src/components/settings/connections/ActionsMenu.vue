<template>
	<span class="actions-menu" @click.stop>
		<Dropdown :options="options" align="end" :disabled="disabled">
			<Button variant="ghost" icon="lucide-ellipsis" :aria-label="label" data-test="row-menu-trigger" />
		</Dropdown>
	</span>
</template>

<script setup>
import { computed } from "vue";
import { Button, Dropdown } from "frappe-ui";

// The ⋯ of a connection row or a connector group, on frappe-ui's Dropdown (keyboard, focus return
// and dismissal are reka's). Items are { key, label, danger? }; a pick emits its key. Clicks never
// reach the row underneath: they must not open the detail page.
const props = defineProps({
	items: { type: Array, required: true },
	// The trigger's accessible name, e.g. "Actions for Gmail".
	label: { type: String, required: true },
	disabled: { type: Boolean, default: false },
});

const emit = defineEmits(["select"]);

const options = computed(() =>
	props.items.map(({ key, label, danger }) => ({
		label,
		theme: danger ? "red" : "gray",
		onClick: () => emit("select", key),
	}))
);
</script>

<style scoped>
.actions-menu {
	display: inline-flex;
	flex: none;
}
</style>
