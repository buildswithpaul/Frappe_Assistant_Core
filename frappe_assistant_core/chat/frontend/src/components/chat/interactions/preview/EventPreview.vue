<template>
	<div class="event-preview" data-test="event-preview">
		<div class="event-card">
			<div v-if="tile" class="event-tile">
				<span class="event-month" data-test="event-month">{{ tile.month }}</span>
				<span class="event-day" data-test="event-day">{{ tile.day }}</span>
			</div>
			<div class="event-text">
				<h4 v-if="title" class="event-title">{{ title }}</h4>
				<div v-if="when" class="event-when" data-test="event-when">{{ when }}</div>
				<div v-if="location" class="event-meta" data-test="event-location">
					<svg class="meta-icon" viewBox="0 0 24 24" aria-hidden="true">
						<path d="M20 10c0 4.99-5.54 10.19-7.4 11.8a1 1 0 0 1-1.2 0C9.54 20.19 4 14.99 4 10a8 8 0 0 1 16 0" />
						<circle cx="12" cy="10" r="3" />
					</svg>
					{{ location }}
				</div>
				<div v-if="guests" class="event-meta" data-test="event-guests">
					<svg class="meta-icon" viewBox="0 0 24 24" aria-hidden="true">
						<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
						<circle cx="9" cy="7" r="4" />
						<path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
					</svg>
					{{ guestLine }}
				</div>
			</div>
		</div>
	</div>
</template>

<script setup>
// A calendar event as the calendar will show it, from eventView(input).
import { computed } from "vue";
import { __ } from "@/utils/i18n";

defineOptions({ name: "EventPreview" });

const props = defineProps({
	title: { type: String, default: "" },
	// `{month, day}`, or null when the start can't be read.
	tile: { type: Object, default: null },
	when: { type: String, default: "" },
	location: { type: String, default: "" },
	guests: { type: Number, default: 0 },
});

const guestLine = computed(() => (props.guests === 1 ? __("1 guest") : __("{0} guests", [props.guests])));
</script>

<style scoped>
.event-preview {
	padding: 0 16px 14px;
}

.event-card {
	display: flex;
	align-items: flex-start;
	gap: 12px;
	padding: 12px;
	border: 1px solid var(--ql-border);
	border-radius: var(--ql-radius-lg, 10px);
}

.event-tile {
	flex: none;
	display: flex;
	flex-direction: column;
	width: 46px;
	overflow: hidden;
	border: 1px solid var(--ql-border);
	border-radius: var(--ql-radius-md, 8px);
	text-align: center;
}

.event-month {
	padding: 2px 0;
	background: var(--ql-accent-soft);
	font-size: 11px;
	font-weight: 700;
	letter-spacing: 0.04em;
	text-transform: uppercase;
	color: var(--ql-accent);
}

.event-day {
	padding: 2px 0 4px;
	font-size: 19px;
	font-weight: 600;
	line-height: 1.2;
	font-variant-numeric: tabular-nums;
	color: var(--ql-text);
}

.event-text {
	display: flex;
	flex-direction: column;
	gap: 3px;
	min-width: 0;
}

/* Georgia stands in where the display serif is not loaded (the Desk widget). */
.event-title {
	margin: 0;
	font-family: var(--ql-font-display, Georgia, serif);
	font-size: 16px;
	font-weight: 600;
	line-height: 1.3;
	color: var(--ql-text);
	overflow-wrap: anywhere;
}

.event-when {
	font-size: 13px;
	color: var(--ql-text);
}

.event-meta {
	display: flex;
	align-items: center;
	gap: 6px;
	font-size: 12.5px;
	color: var(--ql-text-secondary);
	overflow-wrap: anywhere;
}

.meta-icon {
	flex: none;
	width: 13px;
	height: 13px;
	fill: none;
	stroke: currentColor;
	stroke-width: 2;
	stroke-linecap: round;
	stroke-linejoin: round;
}
</style>
