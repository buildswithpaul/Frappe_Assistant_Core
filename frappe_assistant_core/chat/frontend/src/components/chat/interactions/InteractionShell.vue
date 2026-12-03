<template>
	<section
		:class="[FUI_SCOPE, 'ix-card', { 'ix-waiting': !decided, 'ix-destructive': destructive, 'ix-preview': variant === 'preview' }]"
		:aria-label="title"
	>
		<header class="ix-head">
			<div v-if="app || risk || !decided" class="ix-meta">
				<span v-if="app" class="ix-app" data-test="ix-app">
					<img v-if="app.logo && !logoFailed" class="ix-app-logo" :src="app.logo" alt="" @error="logoFailed = true" />
					<span v-else class="ix-app-logo" aria-hidden="true">{{ initial }}</span>
					<span class="ix-app-name">{{ app.name }}</span>
				</span>
				<Badge v-if="risk" class="ix-risk" :class="tone" :theme="riskTheme" data-test="ix-risk">{{ risk.label }}</Badge>
				<Badge v-if="!decided" class="ix-status" variant="ghost" data-test="ix-waiting">
					<template #prefix><span class="ix-dot" :class="tone" aria-hidden="true"></span></template>
					<span class="ix-status-text">{{ __("Waiting for you") }}</span>
				</Badge>
			</div>
			<!-- approval-title / approval-subtitle stay as hooks for the QA and film drivers -->
			<h3 class="ix-title approval-title">{{ title }}</h3>
			<div v-if="subtitle" class="ix-subtitle approval-subtitle">{{ subtitle }}</div>
		</header>
		<div class="ix-body">
			<slot />
		</div>
		<!-- Start: the trust toggle, a link, a decided line. End: the secondary, then the primary button. -->
		<footer v-if="$slots.actions || $slots['actions-start']" class="ix-actions">
			<div v-if="$slots['actions-start']" class="ix-actions-start">
				<slot name="actions-start" />
			</div>
			<div v-if="$slots.actions" class="ix-actions-end">
				<slot name="actions" />
			</div>
		</footer>
	</section>
</template>

<script setup>
import { computed, ref, watch } from "vue";
import { FUI_SCOPE } from "@/constants/frappeUiScope";
import { Badge } from "@/ui/fui";
import { __ } from "@/utils/i18n";

const props = defineProps({
	title: { type: String, required: true },
	// The consequence line under the title.
	subtitle: { type: String, default: "" },
	// The app chip, `{ name, logo? }`: the connected app, or this site for FAC's own tools.
	app: { type: Object, default: null },
	// The risk pill, `{ label, tone: "amber" | "red" }`; its tone also colours the waiting dot.
	risk: { type: Object, default: null },
	// A destructive action (a delete) gets a faint danger edge.
	destructive: { type: Boolean, default: false },
	// "preview" (B) sets a previewed message, record or event apart from the header; "ledger" (A).
	variant: { type: String, default: "ledger" },
	decided: { type: Boolean, default: false },
});

// A logo that fails to load (a dead URL) shows the letter tile instead.
const logoFailed = ref(false);
watch(() => props.app?.logo, () => (logoFailed.value = false));

const isRed = computed(() => props.risk?.tone === "red");
const tone = computed(() => (isRed.value ? "ix-tone-red" : "ix-tone-amber"));
const riskTheme = computed(() => (isRed.value ? "red" : "amber"));
const initial = computed(() => String(props.app?.name || "").trim().charAt(0).toUpperCase());
</script>

<style scoped>
.ix-card {
	container-type: inline-size;
	margin: 8px 0;
	border-radius: var(--ql-radius-xl, 12px);
	border: 1px solid var(--ql-border);
	background: var(--ql-surface);
	overflow: hidden;
}

/* Waiting: a soft lift off the page; the border stays neutral. */
.ix-waiting {
	box-shadow:
		0 1px 2px rgba(26, 26, 23, 0.04),
		0 8px 24px -12px rgba(26, 26, 23, 0.1);
}

/* A delete: a faint danger edge, never a thick stripe. */
.ix-destructive {
	border-color: color-mix(in srgb, var(--ql-danger) 30%, var(--ql-border));
}

.ix-head {
	padding: 14px 16px 12px;
}

/* B: the header names the action, a rule sets the previewed thing apart. */
.ix-preview .ix-head {
	margin-bottom: 12px;
	border-bottom: 1px solid var(--ql-border);
}

.ix-meta {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 6px 8px;
	margin-bottom: 8px;
}

.ix-app {
	display: inline-flex;
	align-items: center;
	gap: 6px;
	min-width: 0;
	max-width: 100%;
	padding: 2px 10px 2px 3px;
	border: 1px solid var(--ql-border);
	border-radius: 999px;
	background: var(--ql-subtle);
	font-size: 12px;
	line-height: 1.4;
	color: var(--ql-text-secondary);
}

.ix-app-logo {
	flex: none;
	display: inline-grid;
	place-items: center;
	width: 20px;
	height: 20px;
	border-radius: 5px;
	border: 1px solid var(--ql-border);
	background: var(--ql-surface);
	font-size: 12px;
	font-weight: 700;
	line-height: 1;
	color: var(--ql-text);
	object-fit: contain;
}

/* A logo always sits on the light plate, so a dark mark stays legible in the dark theme. */
img.ix-app-logo {
	background: var(--ql-logo-plate);
}

.ix-app-name {
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.ix-status {
	display: inline-flex;
	align-items: center;
	gap: 6px;
	margin-left: auto;
	color: var(--ql-text-secondary);
}

.ix-dot {
	width: 7px;
	height: 7px;
	border-radius: 50%;
}

.ix-dot.ix-tone-amber {
	background: var(--ql-warning);
}

.ix-dot.ix-tone-red {
	background: var(--ql-danger);
}

/* Georgia stands in where the display serif is not loaded (the Desk widget). */
.ix-title {
	margin: 0;
	font-family: var(--ql-font-display, Georgia, serif);
	font-size: 17px;
	font-weight: 600;
	line-height: 1.3;
	color: var(--ql-text);
	overflow-wrap: anywhere;
	text-wrap: balance;
}

.ix-subtitle {
	margin: 4px 0 0;
	font-size: 13px;
	line-height: 1.45;
	color: var(--ql-text-secondary);
}

/* The frame's action bar: start holds a toggle or link, end the two buttons. */
.ix-actions {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 8px 12px;
	padding: 12px 16px;
	border-top: 1px solid var(--ql-border);
}

.ix-preview .ix-actions {
	background: var(--ql-subtle);
}

.ix-actions-start {
	display: flex;
	flex: 1 1 auto;
	flex-wrap: wrap;
	align-items: center;
	gap: 6px 12px;
	min-width: 0;
}

.ix-actions-end {
	display: flex;
	align-items: center;
	gap: 8px;
	margin-left: auto;
}

.ix-body:empty {
	display: none;
}

/* Narrow cards (phone, Desk widget): the buttons stack full width, the primary on top. Each card's
   decisionButtons.css makes the buttons themselves fill the width. */
@container (max-width: 420px) {
	.ix-actions-end {
		flex-direction: column-reverse;
		align-items: stretch;
		width: 100%;
	}
}

/* Narrow cards (phone, Desk widget) keep the dot and drop the words. */
@container (max-width: 380px) {
	.ix-status-text {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}
}
</style>
