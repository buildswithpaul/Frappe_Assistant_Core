<template>
	<span class="connector-logo" :style="{ '--logo-size': `${size}px` }" aria-hidden="true">
		<span v-if="icon && !failed" class="connector-logo__plate">
			<img :src="icon" alt="" class="connector-logo__image" data-test="logo-image" @error="failed = true" />
		</span>
		<span v-else class="connector-logo__letter" data-test="logo-letter">{{ initial }}</span>
	</span>
</template>

<script setup>
import { computed, ref, watch } from "vue";

// A connector's logo, or its first letter when AR sends no icon (null) or the
// file fails to load. Decorative: the title always sits beside it.
const props = defineProps({
	icon: { type: String, default: null },
	title: { type: String, default: "" },
	size: { type: Number, default: 40 },
});

const failed = ref(false);
watch(
	() => props.icon,
	() => {
		failed.value = false;
	}
);

const initial = computed(() => (props.title || "?").trim().charAt(0).toUpperCase() || "?");
</script>

<style scoped>
.connector-logo {
	display: inline-flex;
	flex: none;
	width: var(--logo-size);
	height: var(--logo-size);
}

.connector-logo__plate,
.connector-logo__letter {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	width: 100%;
	height: 100%;
	border: 1px solid var(--ql-border);
	border-radius: var(--ql-radius-md);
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
