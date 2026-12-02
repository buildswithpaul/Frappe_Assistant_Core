<template>
	<span class="connector-logo" :style="{ '--logo-size': `${size}px` }" aria-hidden="true">
		<span v-if="src" class="connector-logo__plate">
			<img :src="src" alt="" class="connector-logo__image" data-test="logo-image" @error="failures += 1" />
		</span>
		<span v-else class="connector-logo__letter" data-test="logo-letter">{{ initial }}</span>
	</span>
</template>

<script setup>
import { computed, ref, watch } from "vue";

// A logo, then its fallback (an app's connector logo), then the first letter of the title,
// moving on whenever AR sends no image (null) or the file fails to load. Decorative: the title
// always sits beside it.
const props = defineProps({
	icon: { type: String, default: null },
	fallbackIcon: { type: String, default: null },
	title: { type: String, default: "" },
	size: { type: Number, default: 40 },
});

const failures = ref(0);
watch([() => props.icon, () => props.fallbackIcon], () => {
	failures.value = 0;
});

const sources = computed(() => [...new Set([props.icon, props.fallbackIcon].filter(Boolean))]);
const src = computed(() => sources.value[failures.value] || null);

const initial = computed(() => (props.title || "?").trim().charAt(0).toUpperCase() || "?");
</script>

<style scoped>
.connector-logo {
	display: inline-flex;
	flex: none;
	width: var(--logo-size);
	height: var(--logo-size);
}

/* --logo-radius lets a larger surface round its logo to match (the directory's cards). */
.connector-logo__plate,
.connector-logo__letter {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	width: 100%;
	height: 100%;
	border: 1px solid var(--ql-border);
	border-radius: var(--logo-radius, var(--ql-radius-md));
}

/* Brand fills are fixed, so the plate stays light in every theme (Ruling U2). */
.connector-logo__plate {
	padding: calc(var(--logo-size) * 0.18);
	background: var(--ql-logo-plate);
}

.connector-logo__image {
	width: 100%;
	height: 100%;
	object-fit: contain;
}

.connector-logo__letter {
	background: var(--ql-subtle);
	font-size: calc(var(--logo-size) * 0.4);
	font-weight: 600;
	color: var(--ql-text-secondary);
}
</style>
