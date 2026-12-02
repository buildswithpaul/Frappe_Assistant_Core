<template>
	<section class="fine-tune" data-test="fine-tune">
		<button
			type="button"
			class="fine-tune__toggle"
			:aria-expanded="open"
			data-test="fine-tune-toggle"
			@click="open = !open"
		>
			<span class="fine-tune__title">{{ __("Fine-tune individual tools") }}</span>
			<span class="fine-tune__summary" data-test="fine-tune-summary">{{ summary }}</span>
		</button>

		<div v-if="open" class="fine-tune__body" data-test="fine-tune-body">
			<p v-if="!tools.length" class="fine-tune__empty">
				{{ __("This server exposes no tools.") }}
			</p>

			<input
				v-if="tools.length > FILTER_THRESHOLD"
				v-model="query"
				type="search"
				class="fine-tune__filter"
				:placeholder="__('Filter tools')"
				data-test="filter"
			/>

			<section v-for="group in groups" :key="group.kind" class="fine-tune__group">
				<div class="fine-tune__group-head">
					<h4 class="fine-tune__group-title" :data-test="`group-${group.kind}`">
						{{ group.title }} · {{ group.count }}
					</h4>
					<!-- A group switch acts on the whole group, so it hides while a filter
						narrows the rows: it would change tools the user cannot see. -->
					<input
						v-if="!filtering"
						type="checkbox"
						role="switch"
						class="fine-tune__switch"
						:checked="group.on"
						:disabled="busy"
						:aria-label="__('Use every tool in {0}', [group.title])"
						:data-test="`group-switch-${group.kind}`"
						@change="onGroupSwitch(group, $event)"
					/>
				</div>
				<ul v-if="group.shown.length" class="fine-tune__list">
					<FineTuneRow
						v-for="tool in group.shown"
						:key="tool.name"
						:tool="tool"
						:entry="state[tool.name]"
						:busy="busy"
						@toggle="(name, on) => $emit('toggle', name, on)"
						@set-asks="(name, asks) => $emit('set-asks', name, asks)"
					/>
				</ul>
			</section>

			<p v-if="tools.length && !matches" class="fine-tune__empty">
				{{ __("No tool matches “{0}”.", [query]) }}
			</p>
		</div>
	</section>
</template>

<script setup>
import { computed, ref } from "vue";
import { __ } from "@/utils/i18n";
import { humanToolName } from "@/utils/toolLabel";
import FineTuneRow from "./FineTuneRow.vue";

const FILTER_THRESHOLD = 12;

const props = defineProps({
	// { name, description, read_only, background }
	tools: { type: Array, default: () => [] },
	// deriveAccess state: { [name]: { kind, on, asks } }
	state: { type: Object, default: () => ({}) },
	exceptions: { type: Array, default: () => [] },
	// The managed connection has no level, so its summary counts tools turned off.
	managed: { type: Boolean, default: false },
	startOpen: { type: Boolean, default: false },
	busy: { type: Boolean, default: false },
});

const emit = defineEmits(["toggle", "set-asks", "toggle-group"]);

const open = ref(props.startOpen);
const query = ref("");

const summary = computed(() => {
	if (props.managed) {
		const off = props.tools.filter((tool) => !props.state[tool.name]?.on).length;
		return off ? __("{0} off", [off]) : __("All on");
	}
	const count = props.exceptions.length;
	if (!count) return __("No exceptions");
	return count === 1 ? __("1 exception") : __("{0} exceptions", [count]);
});

function matchesQuery(tool) {
	const needle = query.value.trim().toLowerCase();
	return (
		!needle ||
		tool.name.toLowerCase().includes(needle) ||
		// The row shows the readable name, so that is what the person types.
		humanToolName(tool.name).toLowerCase().includes(needle) ||
		(tool.description ?? "").toLowerCase().includes(needle)
	);
}

const groups = computed(() =>
	[
		{ kind: "read", title: __("Looks things up") },
		{ kind: "change", title: __("Makes changes") },
	]
		.map((group) => {
			const all = props.tools.filter((tool) => props.state[tool.name]?.kind === group.kind);
			return {
				...group,
				all,
				count: all.length,
				on: all.every((tool) => props.state[tool.name].on),
				shown: all.filter(matchesQuery),
			};
		})
		.filter((group) => group.count)
);

const filtering = computed(() => Boolean(query.value.trim()));

const matches = computed(() => groups.value.some((group) => group.shown.length));

// Like each row's switch, the group switch shows stored state until it moves.
function onGroupSwitch(group, event) {
	const on = event.target.checked;
	event.target.checked = group.on;
	emit("toggle-group", group.kind, on);
}
</script>

<style scoped>
.fine-tune {
	display: flex;
	flex-direction: column;
	gap: var(--ql-space-3);
}

.fine-tune__toggle {
	display: flex;
	align-items: baseline;
	justify-content: space-between;
	gap: var(--ql-space-3);
	padding: var(--ql-space-3) var(--ql-space-4);
	border: 1px solid var(--ql-border);
	border-radius: var(--ql-radius-md);
	background: var(--ql-surface);
	font: inherit;
	text-align: left;
	color: var(--ql-text);
	cursor: pointer;
}

.fine-tune__toggle:hover {
	background: var(--ql-subtle);
}

.fine-tune__title {
	font-size: 0.875rem;
	font-weight: 500;
}

.fine-tune__summary {
	flex-shrink: 0;
	font-size: 0.75rem;
	color: var(--ql-text-muted);
}

.fine-tune__body {
	display: flex;
	flex-direction: column;
	gap: var(--ql-space-4);
}

.fine-tune__filter {
	padding: var(--ql-space-2) var(--ql-space-3);
	border: 1px solid var(--ql-border);
	border-radius: var(--ql-radius-sm);
	background: var(--ql-bg);
	font: inherit;
	font-size: 0.8125rem;
	color: var(--ql-text);
}

.fine-tune__filter:focus {
	outline: none;
	border-color: var(--ql-accent);
}

.fine-tune__group-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: var(--ql-space-3);
	padding: 0 var(--ql-space-4) var(--ql-space-2);
}

.fine-tune__group-title {
	margin: 0;
	font-size: 0.6875rem;
	font-weight: 600;
	letter-spacing: 0.08em;
	text-transform: uppercase;
	color: var(--ql-text-secondary);
}

.fine-tune__switch {
	accent-color: var(--ql-accent);
}

.fine-tune__switch:disabled {
	opacity: 0.6;
}

.fine-tune__list {
	margin: 0;
	padding: 0;
	list-style: none;
	border: 1px solid var(--ql-border);
	border-radius: var(--ql-radius-md);
}

.fine-tune__empty {
	margin: 0;
	padding: var(--ql-space-4) 0;
	text-align: center;
	font-size: 0.8125rem;
	color: var(--ql-text-muted);
}
</style>
