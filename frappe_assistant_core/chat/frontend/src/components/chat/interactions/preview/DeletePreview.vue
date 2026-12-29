<template>
	<div class="delete-preview" data-test="delete-preview">
		<div v-if="identifier || lines.length" class="record-tile">
			<span class="record-sheet" aria-hidden="true"></span>
			<div class="record-text">
				<del v-if="identifier" class="record-id" data-test="delete-identifier">{{ identifier }}</del>
				<div v-if="lines.length" class="record-details">{{ lines.join(" · ") }}</div>
			</div>
		</div>
		<p class="delete-consequence" :class="{ 'is-trash': trash }" data-test="delete-consequence">
			<svg class="consequence-icon" viewBox="0 0 24 24" aria-hidden="true">
				<path v-if="trash" d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
				<template v-else>
					<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" />
					<path d="M12 9v4M12 17h.01" />
				</template>
			</svg>
			{{ trash ? __("Moves to Trash") : __("Can't be undone") }}
		</p>
	</div>
</template>

<script setup>
// The record or item a delete removes, struck through, from deleteTile(block, record) or a
// connected app's presenter.
import { computed } from "vue";
import { __ } from "@/utils/i18n";
import { eventWhen } from "./eventView";

defineOptions({ name: "DeletePreview" });

const props = defineProps({
	identifier: { type: String, default: "" },
	details: { type: Array, default: () => [] },
	// A trash tool's item can be restored, so the line says where it goes instead.
	trash: { type: Boolean, default: false },
	// The calendar event being deleted, as AR read it: its date and time lead the details.
	event: { type: Object, default: null },
});

const lines = computed(() => [props.event && eventWhen(props.event), ...props.details].filter(Boolean));
</script>

<style scoped>
.delete-preview {
	display: flex;
	flex-direction: column;
	gap: 10px;
	padding: 2px 16px 14px;
}

.record-tile {
	display: flex;
	align-items: flex-start;
	gap: 14px;
}

/* A page with its lines drawn in: the record, not an icon for "delete". */
.record-sheet {
	position: relative;
	flex: none;
	width: 40px;
	height: 50px;
	border: 1px solid var(--ql-border-hover);
	border-radius: var(--ql-radius-sm, 6px);
	background: linear-gradient(var(--ql-subtle) 0 11px, var(--ql-surface) 11px);
}

.record-sheet::after {
	content: "";
	position: absolute;
	inset: 18px 7px auto 7px;
	height: 20px;
	background: repeating-linear-gradient(var(--ql-border-hover) 0 2px, transparent 2px 6px);
}

.record-text {
	display: flex;
	flex-direction: column;
	gap: 3px;
	min-width: 0;
}

/* Georgia stands in where the display serif is not loaded (the Desk widget). */
.record-id {
	font-family: var(--ql-font-display, Georgia, serif);
	font-size: 17px;
	font-weight: 600;
	line-height: 1.3;
	color: var(--ql-text);
	text-decoration: line-through;
	text-decoration-color: var(--ql-danger);
	text-decoration-thickness: 1.5px;
	overflow-wrap: anywhere;
}

.record-details {
	font-size: 13px;
	line-height: 1.45;
	color: var(--ql-text-secondary);
	overflow-wrap: anywhere;
}

.delete-consequence {
	display: flex;
	align-items: center;
	gap: 8px;
	margin: 0;
	padding: 8px 10px;
	border-radius: var(--ql-radius-md, 8px);
	background: color-mix(in srgb, var(--ql-danger) 8%, transparent);
	font-size: 12.5px;
	font-weight: 500;
	color: color-mix(in srgb, var(--ql-danger) 85%, var(--ql-text));
}

/* The trash keeps it: a plain note, not a warning. */
.delete-consequence.is-trash {
	background: var(--ql-subtle);
	color: var(--ql-text-secondary);
}

.consequence-icon {
	flex: none;
	width: 14px;
	height: 14px;
	fill: none;
	stroke: currentColor;
	stroke-width: 2;
	stroke-linecap: round;
	stroke-linejoin: round;
}
</style>
