<template>
	<li class="fine-tune-row" data-test="tool-row">
		<div class="fine-tune-row__identity">
			<span class="fine-tune-row__name" :title="tool.name" data-test="tool-name">
				{{ readableName }}
				<span v-if="tool.background" class="fine-tune-row__badge" data-test="background-badge">
					{{ __("Runs in background") }}
				</span>
			</span>
			<button
				v-if="description"
				type="button"
				class="fine-tune-row__description"
				:class="{ 'is-expanded': expanded }"
				:aria-expanded="expanded"
				data-test="tool-description"
				@click="expanded = !expanded"
			>
				{{ description }}
			</button>
		</div>

		<div class="fine-tune-row__controls">
			<button
				v-if="showChip"
				type="button"
				class="fine-tune-row__chip"
				:class="{ 'is-asking': entry.asks }"
				:disabled="busy"
				:title="chipHint"
				data-test="asks-chip"
				@click="$emit('set-asks', tool.name, !entry.asks)"
			>
				{{ entry.asks ? __("Asks") : __("Doesn't ask") }}
			</button>
			<input
				type="checkbox"
				role="switch"
				class="fine-tune-row__switch"
				:checked="entry.on"
				:disabled="busy"
				:aria-label="__('Use {0} ({1})', [readableName, tool.name])"
				data-test="tool-switch"
				@change="onSwitch"
			/>
		</div>
	</li>
</template>

<script setup>
import { computed, ref } from "vue";
import { __ } from "@/utils/i18n";
import { humanToolName, plainDescription } from "@/utils/toolLabel";

const props = defineProps({
	tool: { type: Object, required: true },
	// deriveAccess state for this tool: { kind, on, asks }.
	entry: { type: Object, required: true },
	busy: { type: Boolean, default: false },
});

const emit = defineEmits(["toggle", "set-asks"]);

const expanded = ref(false);

const readableName = computed(() => humanToolName(props.tool.name));
const description = computed(() => plainDescription(props.tool.description));

// A change tool always says whether it asks; a read tool only while a stored
// "ask" makes it the exception, and the chip then lets it run freely again.
const showChip = computed(
	() => props.entry.on && (props.entry.kind === "change" || props.entry.asks)
);

const chipHint = computed(() =>
	props.entry.asks ? __("Stop asking before this runs") : __("Ask before this runs")
);

// The switch shows stored state, not the click: it snaps back until the saved
// (or reloaded) settings move it.
function onSwitch(event) {
	const on = event.target.checked;
	event.target.checked = props.entry.on;
	emit("toggle", props.tool.name, on);
}
</script>

<style scoped>
.fine-tune-row {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: var(--ql-space-3);
	padding: var(--ql-space-3) var(--ql-space-4);
}

.fine-tune-row + .fine-tune-row {
	border-top: 1px solid var(--ql-border);
}

.fine-tune-row__identity {
	display: flex;
	flex-direction: column;
	gap: 2px;
	min-width: 0;
}

.fine-tune-row__name {
	font-size: 0.875rem;
	color: var(--ql-text);
	overflow-wrap: anywhere;
}

.fine-tune-row__badge {
	margin-left: var(--ql-space-2);
	padding: 0 6px;
	border: 1px solid var(--ql-border-hover);
	border-radius: 9999px;
	font-family: inherit;
	font-size: 0.6875rem;
	color: var(--ql-text-muted);
	white-space: nowrap;
}

.fine-tune-row__description {
	display: -webkit-box;
	overflow: hidden;
	padding: 0;
	border: none;
	background: none;
	font: inherit;
	font-size: 0.75rem;
	line-height: 1.4;
	text-align: left;
	color: var(--ql-text-secondary);
	cursor: pointer;
	-webkit-line-clamp: 1;
	-webkit-box-orient: vertical;
}

.fine-tune-row__description.is-expanded {
	display: block;
}

.fine-tune-row__controls {
	display: flex;
	flex-shrink: 0;
	align-items: center;
	gap: var(--ql-space-3);
}

.fine-tune-row__chip {
	padding: 2px 8px;
	border: 1px solid var(--ql-border);
	border-radius: 9999px;
	background: var(--ql-surface);
	font: inherit;
	font-size: 0.6875rem;
	color: var(--ql-text-muted);
	white-space: nowrap;
	cursor: pointer;
}

.fine-tune-row__chip.is-asking {
	border-color: var(--ql-border-hover);
	background: var(--ql-subtle);
	color: var(--ql-text);
}

.fine-tune-row__chip:disabled,
.fine-tune-row__switch:disabled {
	cursor: default;
	opacity: 0.6;
}

.fine-tune-row__switch {
	accent-color: var(--ql-accent);
}
</style>
