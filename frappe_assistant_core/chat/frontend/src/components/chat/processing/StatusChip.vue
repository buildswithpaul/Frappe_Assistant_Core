<template>
	<span class="status-chip" :class="`chip-${status}`" v-bind="labelling">
		<svg
			v-if="status === 'running'"
			:class="{ 'chip-spinner': spinning }"
			viewBox="0 0 24 24"
			fill="none"
		>
			<circle
				cx="12"
				cy="12"
				r="10"
				stroke="currentColor"
				stroke-width="3"
				opacity="0.25"
			/>
			<path
				d="M12 2a10 10 0 0 1 10 10"
				stroke="currentColor"
				stroke-width="3"
				stroke-linecap="round"
			/>
		</svg>
		<!-- The clock the card header shows while it waits -->
		<svg v-else-if="status === 'waiting'" viewBox="0 0 24 24" fill="none" stroke="currentColor">
			<circle cx="12" cy="12" r="9" stroke-width="3" />
			<path stroke-linecap="round" stroke-width="3" d="M12 7v5l3 2" />
		</svg>
		<svg v-else-if="status === 'queued'" viewBox="0 0 24 24" fill="none" stroke="currentColor">
			<circle cx="12" cy="12" r="8" stroke-width="3" />
		</svg>
		<svg v-else-if="status === 'unknown'" viewBox="0 0 24 24" fill="none" stroke="currentColor">
			<path stroke-linecap="round" stroke-width="3" d="M6 12h12" />
		</svg>
		<svg
			v-else-if="status === 'error'"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
		>
			<path
				stroke-linecap="round"
				stroke-linejoin="round"
				stroke-width="3"
				d="M6 18L18 6M6 6l12 12"
			/>
		</svg>
		<svg
			v-else-if="status === 'stopped' || status === 'declined'"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
		>
			<circle cx="12" cy="12" r="8" stroke-width="3" />
			<path stroke-linecap="round" stroke-width="3" d="M7 17L17 7" />
		</svg>
		<svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor">
			<path
				stroke-linecap="round"
				stroke-linejoin="round"
				stroke-width="3"
				d="M5 13l4 4L19 7"
			/>
		</svg>
	</span>
</template>

<script setup>
import { computed } from "vue";
import { __ } from "@/utils/i18n";

const props = defineProps({
	// "running" | "waiting" | "queued" | "success" | "error" | "declined" | "stopped" |
	// "cancelled" | "unknown"
	status: { type: String, required: true },
	// The status word a screen reader hears, where the row does not already say it.
	label: { type: String, default: "" },
	// False draws `running` as a still arc, for a step nothing is known to be moving.
	spinning: { type: Boolean, default: true },
});

// Named even without a label: nothing else on a row need say that the step has not started, or
// that its outcome is not known.
function ownWord(status) {
	if (status === "waiting") return __("Waiting");
	if (status === "queued") return __("Queued");
	if (status === "unknown") return __("Outcome unknown");
	return "";
}

const labelling = computed(() => {
	const word = props.label || ownWord(props.status);
	return word ? { role: "img", "aria-label": word } : {};
});
</script>

<style scoped>
.status-chip {
	flex-shrink: 0;
	width: 14px;
	height: 14px;
	border-radius: 50%;
	display: inline-flex;
	align-items: center;
	justify-content: center;
	background: color-mix(in srgb, var(--ql-accent) 14%, transparent);
	color: var(--ql-accent);
}

.status-chip svg {
	width: 9px;
	height: 9px;
}

.chip-running {
	background: color-mix(in srgb, var(--ql-warning) 16%, transparent);
	color: var(--ql-warning);
}

.chip-waiting {
	background: color-mix(in srgb, var(--ql-gold, #c9a227) 16%, transparent);
	color: var(--ql-gold, #c9a227);
}

.chip-queued,
.chip-unknown,
.chip-stopped,
.chip-declined {
	background: color-mix(in srgb, var(--ql-text-muted) 16%, transparent);
	color: var(--ql-text-muted);
}

.chip-error {
	background: color-mix(in srgb, var(--ql-danger) 16%, transparent);
	color: var(--ql-danger);
}

.chip-spinner {
	animation: timeline-spin 1s linear infinite;
}

@keyframes timeline-spin {
	from {
		transform: rotate(0deg);
	}
	to {
		transform: rotate(360deg);
	}
}

@media (prefers-reduced-motion: reduce) {
	.chip-spinner {
		animation: none;
	}
}
</style>
