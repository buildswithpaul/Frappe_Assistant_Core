<template>
	<section class="access-card" data-test="access-card">
		<div
			ref="groupEl"
			class="access-card__options"
			role="radiogroup"
			:aria-label="__('Access level')"
		>
			<button
				v-for="(option, index) in options"
				:key="option.value"
				type="button"
				role="radio"
				class="access-card__option"
				:class="{ 'is-checked': option.value === level }"
				:aria-checked="option.value === level"
				:tabindex="index === tabStop ? 0 : -1"
				:disabled="busy"
				:data-test="`level-${option.value}`"
				@click="$emit('choose', option.value)"
				@keydown="onKeydown($event, index)"
			>
				<span class="access-card__dot" aria-hidden="true" />
				<span class="access-card__text">
					<span class="access-card__label">
						{{ option.label }}
						<span
							v-if="option.value === 'ask'"
							class="access-card__chip"
							data-test="recommended"
						>
							{{ __("Recommended") }}
						</span>
					</span>
					<span class="access-card__sub">{{ option.sub }}</span>
					<span
						v-if="option.value === level && exceptionCount"
						class="access-card__exceptions"
						data-test="level-exceptions"
					>
						{{ exceptionLabel }}
					</span>
				</span>
			</button>
		</div>
	</section>
</template>

<script setup>
import { computed, ref } from "vue";
import { __ } from "@/utils/i18n";

const props = defineProps({
	// The level derived from stored settings; null when nothing is derivable.
	level: { type: String, default: null },
	exceptionCount: { type: Number, default: 0 },
	busy: { type: Boolean, default: false },
});

defineEmits(["choose"]);

const options = [
	{
		value: "read_only",
		label: __("Read only"),
		sub: __("Look things up, never change anything"),
	},
	{
		value: "ask",
		label: __("Read, and ask before changes"),
		sub: __("You approve every change in chat"),
	},
	{ value: "full", label: __("Full access"), sub: __("Changes run without asking") },
];

// One tab stop for the group; the arrow keys move between the levels. Focus
// moves without choosing: every choice saves at once (and may ask to confirm), so
// selection-follows-focus would write on each key press. Enter or Space chooses.
const NEXT_KEYS = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };
const groupEl = ref(null);

const tabStop = computed(() => Math.max(0, options.findIndex((o) => o.value === props.level)));

function onKeydown(event, index) {
	const step = NEXT_KEYS[event.key];
	if (!step) return;
	event.preventDefault();
	const next = (index + step + options.length) % options.length;
	// Ref arrays in v-for do not promise source order; the DOM does.
	groupEl.value?.querySelectorAll('[role="radio"]')[next]?.focus();
}

const exceptionLabel = computed(() =>
	props.exceptionCount === 1
		? __("1 exception")
		: __("{0} exceptions", [props.exceptionCount])
);
</script>

<style scoped>
.access-card__options {
	display: flex;
	flex-direction: column;
	border: 1px solid var(--ql-border);
	border-radius: var(--ql-radius-md);
	overflow: hidden;
}

.access-card__option {
	display: flex;
	align-items: flex-start;
	gap: var(--ql-space-3);
	padding: var(--ql-space-3) var(--ql-space-4);
	border: none;
	background: var(--ql-surface);
	font: inherit;
	text-align: left;
	color: var(--ql-text);
	cursor: pointer;
}

.access-card__option + .access-card__option {
	border-top: 1px solid var(--ql-border);
}

.access-card__option:hover:not(:disabled) {
	background: var(--ql-subtle);
}

.access-card__option.is-checked {
	background: var(--ql-subtle);
}

.access-card__option:disabled {
	cursor: default;
	opacity: 0.7;
}

.access-card__option:focus-visible {
	outline: 2px solid var(--ql-accent);
	outline-offset: -2px;
}

.access-card__dot {
	flex-shrink: 0;
	width: 16px;
	height: 16px;
	margin-top: 2px;
	border: 1.5px solid var(--ql-border-hover);
	border-radius: 50%;
	background: var(--ql-surface);
}

.is-checked .access-card__dot {
	border: 5px solid var(--ql-accent);
}

.access-card__text {
	display: flex;
	flex-direction: column;
	gap: 2px;
	min-width: 0;
}

.access-card__label {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: var(--ql-space-2);
	font-size: 0.875rem;
	font-weight: 500;
}

.access-card__chip {
	padding: 0 6px;
	border: 1px solid var(--ql-border-hover);
	border-radius: 9999px;
	font-size: 0.6875rem;
	font-weight: 400;
	color: var(--ql-text-secondary);
}

.access-card__sub,
.access-card__exceptions {
	font-size: 0.75rem;
	color: var(--ql-text-muted);
}
</style>
