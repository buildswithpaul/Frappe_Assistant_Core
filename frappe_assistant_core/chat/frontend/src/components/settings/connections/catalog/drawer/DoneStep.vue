<template>
	<div class="done-step" data-test="added">
		<span class="done-step__mark" aria-hidden="true">
			<svg viewBox="0 0 24 24" class="done-step__check">
				<path d="M20 6 9 17l-5-5" pathLength="1" />
			</svg>
		</span>
		<h3 class="done-step__title" data-step-heading tabindex="-1">{{ heading }}</h3>
		<p class="done-step__lead">{{ __("Try it in a conversation:") }}</p>
		<p class="done-step__try" data-test="try-asking">
			<span class="lucide-message-circle done-step__try-icon" aria-hidden="true" />
			<span>{{ example }}</span>
		</p>
	</div>
</template>

<script setup>
import { __ } from "@/utils/i18n";

// The panel's last step: what was connected and one question to try. Its actions (Done, Start a
// conversation) sit in the panel's footer.
defineProps({
	heading: { type: String, required: true },
	example: { type: String, required: true },
});
</script>

<style scoped>
.done-step {
	display: flex;
	flex-direction: column;
	align-items: center;
	padding: 40px 12px 24px;
	text-align: center;
}

.done-step__mark {
	display: grid;
	place-items: center;
	width: 64px;
	height: 64px;
	margin-bottom: 18px;
	border-radius: 50%;
	background: var(--ql-accent-soft);
	color: var(--ql-accent);
}

.done-step__check {
	width: 30px;
	height: 30px;
	fill: none;
	stroke: currentColor;
	stroke-width: 2.4;
	stroke-linecap: round;
	stroke-linejoin: round;
}

/* The mark pops in and its tick draws itself, unless the user asked for less motion
   (DrawerShell sets data-motion once, from prefers-reduced-motion). */
[data-motion="slide"] .done-step__mark {
	animation: done-step-pop 0.5s cubic-bezier(0.32, 0.72, 0, 1) both;
}

[data-motion="slide"] .done-step__check path {
	stroke-dasharray: 1;
	stroke-dashoffset: 1;
	animation: done-step-draw 0.45s 0.2s ease-out forwards;
}

.done-step__title {
	margin: 0 0 6px;
	font-family: var(--ql-font-display);
	font-size: 22px;
	font-weight: 600;
	line-height: 1.2;
	color: var(--ql-text);
	word-break: break-word;
}

.done-step__lead {
	margin: 0;
	font-size: 14px;
	color: var(--ql-text-secondary);
}

.done-step__try {
	display: inline-flex;
	align-items: center;
	gap: 8px;
	max-width: 100%;
	margin: 18px 0 0;
	padding: 8px 14px;
	border: 1px solid var(--ql-border);
	border-radius: 999px;
	background: var(--ql-subtle);
	font-size: 14px;
	color: var(--ql-text);
	text-align: left;
}

.done-step__try-icon {
	flex: none;
	width: 14px;
	height: 14px;
	color: var(--ql-text-secondary);
}

@keyframes done-step-pop {
	from {
		transform: scale(0.6);
		opacity: 0;
	}
}

@keyframes done-step-draw {
	to {
		stroke-dashoffset: 0;
	}
}
</style>
