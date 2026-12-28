<template>
	<span class="shimmer-text" :class="{ 'is-active': active && !preferences.reduceMotion }"><slot /></span>
</template>

<script setup>
// Text that shimmers while what it names is happening. It stays still for Settings > Appearance >
// Reduce motion: read here, as a class on <html> cannot be matched from the widget's shadow root.
import { storedPreferences } from "@/composables/usePreferences";

defineProps({
	active: { type: Boolean, default: true },
});

const preferences = storedPreferences();
</script>

<!-- Scoped: `is-active` is used by other components, and the widget ships one stylesheet. -->
<style scoped>
.shimmer-text {
	color: var(--ql-text-secondary);
}

.shimmer-text.is-active {
	background: linear-gradient(
		90deg,
		var(--ql-text-secondary) 35%,
		var(--ql-text) 50%,
		var(--ql-text-secondary) 65%
	);
	background-size: 250% 100%;
	-webkit-background-clip: text;
	background-clip: text;
	color: transparent;
	animation: shimmer-sweep 1.8s linear infinite;
}

@keyframes shimmer-sweep {
	from {
		background-position: 100% 0;
	}
	to {
		background-position: -50% 0;
	}
}

@media (prefers-reduced-motion: reduce) {
	.shimmer-text.is-active {
		background: none;
		color: var(--ql-text-secondary);
		animation: none;
	}
}

@media (forced-colors: active) {
	.shimmer-text.is-active {
		background: none;
		color: CanvasText;
		animation: none;
	}
}
</style>
