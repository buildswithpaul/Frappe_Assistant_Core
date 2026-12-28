<template>
	<div :class="{ 'processing-indicator': visible }">
		<div class="processing-status">
			<span v-if="visible" class="processing-dot"></span>
			<!-- Always in the DOM, so a screen reader hears each new line -->
			<span class="processing-text" aria-live="polite">{{ shownLine }}</span>
			<span v-if="seconds >= SECONDS_FROM" class="processing-seconds" aria-hidden="true">
				{{ __("{0}s", [seconds]) }}
			</span>
		</div>

		<transition name="fade">
			<div v-if="tip" class="processing-tip">
				{{ tip }}
			</div>
		</transition>
	</div>
</template>

<script setup>
import { computed, onUnmounted, ref, watch } from "vue";
import { useChatStore } from "@/stores/chatStore";
import { __ } from "@/utils/i18n";
import { waitingLine, waitingTip } from "./processing/waitingLine";

// Seconds into one line before the count, then the tip, appear.
const SECONDS_FROM = 3;
const TIP_FROM = 10;

const props = defineProps({
	blocks: {
		type: Array,
		default: () => [],
	},
	busyRetrying: {
		type: Boolean,
		default: false,
	},
	// False while something else shows progress: only the empty live region stays.
	visible: {
		type: Boolean,
		default: true,
	},
});

const chatStore = useChatStore();

// A message queued during the turn has not been sent, so its files are not being read.
const fileCount = computed(
	() => chatStore.messages.findLast((m) => m.role === "user" && !m.queued)?.files?.length ?? 0
);

const shownLine = computed(() =>
	props.visible
		? waitingLine({ blocks: props.blocks, fileCount: fileCount.value, busyRetrying: props.busyRetrying })
		: ""
);

const seconds = ref(0);
const tip = ref("");
let timer = null;

// The tip is chosen once, when it is first due.
function tick(since) {
	seconds.value = Math.floor((Date.now() - since) / 1000);
	if (tip.value || seconds.value < TIP_FROM) return;
	const touch = window.matchMedia?.("(pointer: coarse)").matches;
	tip.value = waitingTip(props.blocks, Math.random() * 100, { touch });
}

// A new line, or hiding it, starts the seconds and tip over.
watch(
	shownLine,
	(line) => {
		clearInterval(timer);
		seconds.value = 0;
		tip.value = "";
		if (!line) return;
		const since = Date.now();
		timer = setInterval(() => tick(since), 1000);
	},
	{ immediate: true }
);

onUnmounted(() => clearInterval(timer));
</script>

<style scoped>
.processing-indicator {
	display: flex;
	flex-direction: column;
	gap: 0.75rem;
	padding: 0.75rem 0;
}

.processing-status {
	display: flex;
	align-items: center;
	gap: 0.5rem;
}

.processing-dot {
	width: 0.5rem;
	height: 0.5rem;
	background-color: var(--ql-accent);
	border-radius: 50%;
	animation: processing-pulse 1.5s ease-in-out infinite;
}

.processing-text {
	font-size: 0.875rem;
	color: var(--ql-text-muted);
	font-style: italic;
}

.processing-seconds {
	font-size: 0.75rem;
	color: var(--ql-text-muted);
	font-variant-numeric: tabular-nums;
}

.processing-tip {
	font-size: 0.8125rem;
	color: var(--ql-text-muted);
	padding-left: 1rem;
	border-left: 2px solid var(--ql-border);
	line-height: 1.5;
}

/* Animation */
@keyframes processing-pulse {
	0%,
	100% {
		opacity: 0.4;
		transform: scale(0.9);
	}
	50% {
		opacity: 1;
		transform: scale(1.1);
	}
}

/* The tip fades in; it goes at once when the line changes. */
.fade-enter-active {
	transition: opacity 0.3s ease;
}

.fade-enter-from {
	opacity: 0;
}
</style>
