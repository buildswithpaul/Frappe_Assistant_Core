<template>
	<!-- The card's one control. Its ::after stretches over the whole card, so a click anywhere on
	     the card lands here; what shows is its face: the + (Add on a featured card) or a badge. -->
	<Button
		v-if="!face"
		class="app-card-action is-add"
		:variant="featured ? 'solid' : 'subtle'"
		:icon="featured ? undefined : 'lucide-plus'"
		:icon-left="featured ? 'lucide-plus' : undefined"
		:aria-label="__('Add {0}', [entry.name])"
		data-test="app-card-action"
		@click="emit('open')"
	>
		<template v-if="featured">{{ __("Add") }}</template>
	</Button>
	<button
		v-else
		type="button"
		class="app-card-action is-badge"
		:aria-label="__('{0}: {1}', [entry.name, face.text])"
		data-test="app-card-action"
		@click="emit('open')"
	>
		<Badge :theme="face.theme" size="lg" class="app-card-action__badge">
			<template #prefix><span :class="face.icon" class="app-card-action__icon" aria-hidden="true" /></template>
			{{ face.text }}
		</Badge>
	</button>
</template>

<script setup>
import { computed } from "vue";
import { Badge, Button } from "frappe-ui";
import { __ } from "@/utils/i18n";

const props = defineProps({
	entry: { type: Object, required: true },
	featured: { type: Boolean, default: false },
});

const emit = defineEmits(["open"]);

// The badge a card wears instead of +, or null when the app can be added. A plan lock comes
// first: whatever the app's state, the plan is what stands in the way, and the panel explains it.
const face = computed(() => {
	const { locked, lockLine, state } = props.entry;
	if (locked) return { theme: "gray", icon: "lucide-lock", text: lockLine };
	if (state === "reauth") return { theme: "amber", icon: "lucide-triangle-alert", text: __("Sign in again") };
	if (state === "available") return null;
	return { theme: "green", icon: "lucide-check", text: __("Connected") };
});
</script>

<style scoped>
.app-card-action {
	cursor: pointer;
}

.app-card-action::after {
	content: "";
	position: absolute;
	inset: 0;
	border-radius: var(--app-card-radius);
}

/* The focus ring goes round the card the control stands for, not round its face. */
.app-card-action:focus-visible {
	outline: none;
}

.app-card-action:focus-visible::after {
	outline: 2px solid var(--ql-accent);
	outline-offset: 2px;
}

.app-card-action.is-badge {
	display: inline-flex;
	min-width: 0;
	max-width: 100%;
	padding: 0;
	border: 0;
	border-radius: 999px;
	background: none;
	font: inherit;
	color: inherit;
}

.app-card-action__badge {
	min-width: 0;
	max-width: 100%;
}

.app-card-action__icon {
	font-size: 12px;
}
</style>
