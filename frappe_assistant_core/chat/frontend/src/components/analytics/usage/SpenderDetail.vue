<template>
	<div class="spender-detail" data-test="detail">
		<h2 v-if="name" class="detail-name">{{ name }}</h2>
		<!-- Under a chip the row shows only part, so the whole is stated on a phone too. -->
		<template v-if="name || filtered">
			<p class="detail-total" data-test="detail-total">{{ formatCredits(spender.credits) }}</p>
			<p class="detail-muted" data-test="detail-caption">{{ totalCaption }}</p>
		</template>

		<template v-for="section in sections" :key="section.id">
			<h3 class="detail-heading">
				{{ section.title }} <span v-if="section.hint" class="detail-muted">{{ section.hint }}</span>
			</h3>
			<p v-if="!section.rows.length" class="detail-muted">{{ section.empty }}</p>
			<ul v-else class="detail-list">
				<li v-for="row in section.rows" :key="row.key" class="detail-bar">
					<span class="detail-label">{{ row.label }}</span>
					<ShareBar
						:segments="[{ key: row.key, value: row.value, token: section.token }]"
						:max="section.max"
					/>
					<b class="detail-value">{{ row.text }}</b>
				</li>
			</ul>
		</template>

		<template v-if="spender.kind === 'person'">
			<h3 class="detail-heading">{{ __("Most expensive conversations") }}</h3>
			<p v-if="conversationsNote" class="detail-muted">{{ conversationsNote }}</p>
			<ul v-else class="detail-list">
				<li
					v-for="conversation in conversations.slice(0, TOP_CONVERSATIONS)"
					:key="conversation.conversation_id"
					class="detail-conversation"
				>
					<button
						type="button"
						class="conversation-link"
						data-test="conversation"
						@click="emit('select-conversation', conversation.conversation_id)"
					>
						{{ conversation.title }}
					</button>
					<b class="detail-value">{{ formatCredits(conversation.total_credits) }}</b>
				</li>
			</ul>
			<p v-if="atLimit" class="detail-footer">
				{{ __("At their monthly limit.") }}
				<router-link class="detail-link" to="/settings/users">{{ __("Raise it") }}</router-link>
			</p>
		</template>

		<template v-else-if="spender.kind === 'flow'">
			<p class="detail-footer detail-muted">
				{{
					__("From Flow's records on this site. FAC Cloud bills Flow to the site, not to an agent or a person.")
				}}
			</p>
			<p class="detail-footer">
				<router-link class="detail-link" :to="{ name: 'connections-flow' }">
					{{ __("Open Flow settings") }}
				</router-link>
			</p>
		</template>

		<p v-else-if="spender.kind === 'keys'" class="detail-footer detail-muted">
			{{ __("Keys made in FAC Cloud, other than Flow's.") }}
		</p>
	</div>
</template>

<script setup>
/** What one spender's credits went on. A person's panel also has their costliest conversations. */
import { computed } from "vue";
import { sourceLabel } from "@/components/analytics/sourceLabel";
import { __ } from "@/utils/i18n";
import { formatModelId } from "@/utils/modelLabel";
import ShareBar from "./ShareBar.vue";
import { formatCredits } from "./usageHelpers";
import { GROUP_META, GROUPS } from "./usageMath";

const TOP_CONVERSATIONS = 3;
// A key's usage has this one source, which says nothing about what it was for.
const KEY_SOURCE = "API";
// Flow names an app's agent "<app>/<title>".
const APP_PREFIX = /^[a-z0-9_]+\//;

const props = defineProps({
	spender: { type: Object, required: true },
	// Given where the panel stands apart from the spender's row, to head it with their total.
	name: { type: String, default: null },
	// A chip is on, so the row shows only the spender's credits in that group.
	filtered: { type: Boolean, default: false },
	// Last month's window.
	previous: { type: Boolean, default: false },
	// This person's conversations, costliest first; null while they load.
	conversations: { type: Array, default: null },
	conversationsFailed: { type: Boolean, default: false },
	// [{agent, runs}] for the window, from get_flow_runs; null while they load.
	flowRuns: { type: Array, default: null },
	flowRunsFailed: { type: Boolean, default: false },
	membersAtLimitIds: { type: Array, default: () => [] },
});

const emit = defineEmits(["select-conversation"]);

const barSection = (id, title, token, rows, extra = {}) => ({
	id,
	title,
	token,
	rows,
	max: Math.max(...rows.map((row) => row.value)),
	...extra,
});

/** `{name: credits}` as labelled rows, biggest first. */
const creditRows = (totals, label) =>
	Object.entries(totals)
		.map(([key, value]) => ({ key, value, label: label(key), text: formatCredits(value) }))
		.sort((a, b) => b.value - a.value);

const runRows = (runs) =>
	runs.map(({ agent, runs: count }) => ({
		key: agent,
		value: count,
		label: agent.replace(APP_PREFIX, ""),
		text: count === 1 ? __("1 run") : __("{0} runs", [count.toLocaleString()]),
	}));

// Each is a whole sentence for the translator, one credit and many.
function captionFor(previous, filtered, one) {
	if (previous && filtered) {
		return one
			? __("credit in the previous month, across all groups")
			: __("credits in the previous month, across all groups");
	}
	if (previous) return one ? __("credit in the previous month") : __("credits in the previous month");
	if (filtered) {
		return one ? __("credit this cycle, across all groups") : __("credits this cycle, across all groups");
	}
	return one ? __("credit this cycle") : __("credits this cycle");
}

const totalCaption = computed(() =>
	captionFor(props.previous, props.filtered, Math.round(props.spender.credits) === 1),
);

// What stands in for the list, so nothing is called empty while it loads or after it fails.
const conversationsNote = computed(() => {
	if (props.conversationsFailed) return __("Couldn't load conversations.");
	if (props.conversations === null) return __("Loading conversations...");
	return props.conversations.length ? null : __("No saved conversations in this period.");
});

// The runs are those on the FAC Cloud models Flow is connected to now, within the window.
function noRunsNote() {
	if (props.flowRunsFailed) return __("Couldn't load runs.");
	if (props.flowRuns === null) return __("Loading runs...");
	return __("No runs on FAC Cloud found for this period.");
}

const sections = computed(() => {
	const { kind, groups, sources, models } = props.spender;
	const token = GROUP_META[GROUPS.find((group) => groups[group])]?.token;
	const list = [];
	if (kind !== "flow" && Object.keys(sources).some((source) => source !== KEY_SOURCE)) {
		list.push(barSection("sources", __("What it was for"), token, creditRows(sources, sourceLabel)));
	}
	list.push(barSection("models", __("By model"), token, creditRows(models, formatModelId)));
	if (kind === "flow") {
		const runs = props.flowRunsFailed ? [] : runRows(props.flowRuns ?? []);
		list.push(
			barSection("runs", __("Runs by agent"), GROUP_META.background.token, runs, {
				hint: __("(runs, not credits)"),
				empty: noRunsNote(),
			}),
		);
	}
	return list;
});

const atLimit = computed(() => {
	// AR's user id and the member list's can differ in case. The limit is this month's.
	const id = props.spender.user_id?.toLowerCase();
	return !props.previous && props.membersAtLimitIds.some((member) => member.toLowerCase() === id);
});
</script>

<style scoped>
.spender-detail {
	font-size: 0.875rem;
	color: var(--ql-text);
	font-weight: 400;
}

.detail-name {
	margin: 0 0 0.25rem;
	font-size: 0.875rem;
	font-weight: 700;
	overflow-wrap: anywhere;
}

.detail-total {
	margin: 0;
	font-size: 1.75rem;
	font-weight: 700;
	font-variant-numeric: tabular-nums;
}

.detail-muted {
	margin: 0;
	font-size: 0.8125rem;
	font-weight: 400;
	color: var(--ql-text-muted);
}

.detail-heading {
	margin: 1.125rem 0 0.5rem;
	font-size: 0.8125rem;
	font-weight: 700;
}

/* The first heading needs no space above it where there is no name over it. */
.detail-heading:first-child {
	margin-top: 0;
}

.detail-list {
	list-style: none;
	margin: 0;
	padding: 0;
}

.detail-bar {
	display: grid;
	grid-template-columns: minmax(0, 8rem) minmax(0, 1fr) auto;
	gap: 0.625rem;
	align-items: center;
	padding: 0.25rem 0;
}

.detail-label {
	color: var(--ql-text-secondary);
	overflow-wrap: anywhere;
}

.detail-value {
	font-variant-numeric: tabular-nums;
	white-space: nowrap;
	text-align: right;
}

.detail-conversation {
	display: flex;
	justify-content: space-between;
	gap: 0.625rem;
	padding: 0.25rem 0;
}

.conversation-link {
	min-width: 0;
	padding: 0;
	border: none;
	background: none;
	font: inherit;
	text-align: left;
	overflow-wrap: anywhere;
	cursor: pointer;
}

.conversation-link,
.detail-link {
	color: var(--ql-accent);
	font-weight: 600;
}

.detail-footer {
	margin: 0.875rem 0 0;
}
</style>
