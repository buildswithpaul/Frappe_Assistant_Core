<template>
	<section class="spend">
		<div class="spend-card">
			<SpendToolbar
				v-model:view="view"
				:chips="chips"
				:filter="groupFilter"
				@update:filter="filter = $event"
			/>

			<!-- Every chat this site keeps: neither a chip nor the selected person narrows it. -->
			<template v-if="view === 'conversation'">
				<!-- With no rows, the list would claim the period has no conversations. -->
				<ConversationList
					v-if="!conversationsFailed || conversations.length"
					:conversations="conversations"
					:is-admin="true"
					:loading="conversationsLoading"
					:has-more="hasMore && !conversationsFailed"
					:total-credits="0"
					@select="emit('select-conversation', $event)"
					@load-more="emit('load-more')"
				/>
				<p v-if="conversationsFailed" class="spend-note">
					{{ __("Couldn't load conversations.") }}
					<button
						type="button"
						class="spend-retry"
						data-test="retry-conversations"
						@click="emit('retry-conversations')"
					>
						{{ __("Retry") }}
					</button>
				</p>
			</template>
			<p v-else-if="emptyText" class="spend-empty">{{ emptyText }}</p>
			<table v-else class="spend-table">
				<thead>
					<tr>
						<th scope="col" class="col-name">
							{{ view === "spender" ? __("Spender") : __("Model") }}
						</th>
						<th v-if="showSpark" scope="col" class="col-spark">
							{{ previous ? __("Previous month") : __("This cycle") }}
						</th>
						<th v-if="!isMobile" scope="col">{{ __("Share") }}</th>
						<th scope="col" class="col-credits">{{ __("Credits") }}</th>
					</tr>
				</thead>
				<tbody>
					<template v-for="row in rows" :key="row.key">
						<tr
							:class="{ 'spend-row': row.spender, selected: isSelected(row) }"
							data-test="row"
							@click="row.spender && (chosenKey = row.key)"
						>
							<th scope="row" class="cell-name">
								<div class="name-line">
									<span
										v-if="row.token"
										class="dot"
										:style="{ backgroundColor: `var(${row.token})` }"
										aria-hidden="true"
									></span>
									<!-- The row takes the click; the button lets the keyboard reach it. -->
									<button
										v-if="row.spender"
										type="button"
										class="row-name"
										:aria-pressed="isSelected(row)"
										data-test="row-name"
									>
										{{ row.name }}
									</button>
									<span v-else data-test="row-name">{{ row.name }}</span>
								</div>
							</th>
							<td v-if="showSpark"><Sparkline :values="row.series" :token="row.token" /></td>
							<td v-if="!isMobile"><ShareBar :segments="row.segments" :max="shareMax" /></td>
							<td class="col-credits"><b>{{ formatCredits(row.credits) }}</b></td>
						</tr>
						<tr v-if="isMobile && isSelected(row)" class="detail-row" data-test="detail-row">
							<td :colspan="columns">
								<SpenderDetail
									v-bind="detail"
									@select-conversation="emit('select-conversation', $event)"
								/>
							</td>
						</tr>
					</template>
					<tr
						v-if="gap"
						:title="__('Credits your plan was charged that FAC Cloud\'s usage records don\'t break down.')"
					>
						<th scope="row" class="cell-name">
							<div class="name-line">
								<span class="dot ql-hatched" aria-hidden="true"></span>
								{{ __("Not itemised") }}
							</div>
						</th>
						<td :colspan="columns - 1" class="col-credits">{{ formatCredits(gap) }}</td>
					</tr>
				</tbody>
				<tfoot>
					<tr data-test="total">
						<th scope="row" :colspan="columns - 1">{{ totalLabel }}</th>
						<td class="col-credits">{{ formatCredits(total) }}</td>
					</tr>
				</tfoot>
			</table>

			<p v-if="isOver && !emptyText && view !== 'conversation'" class="spend-note">
				{{
					__("Includes usage the plan's counter does not, such as usage from before an upgrade or a late payment.")
				}}
			</p>
			<p v-if="flowState?.flow && !flowState.using_fac_cloud" class="spend-note" data-test="flow-offer">
				{{ flowOffer[0]
				}}<router-link class="spend-link" :to="{ name: 'connections-flow' }">{{
					__("Connect it")
				}}</router-link
				>{{ flowOffer[1] }}
			</p>
		</div>

		<aside v-if="view === 'spender' && !isMobile && selected" class="spend-side" data-test="side">
			<SpenderDetail
				v-bind="detail"
				:name="selected.name"
				@select-conversation="emit('select-conversation', $event)"
			/>
		</aside>
	</section>
</template>

<script setup>
import { computed, ref, watch } from "vue";
import ConversationList from "@/components/analytics/ConversationList.vue";
import { formatResetDate } from "@/components/spotlight/spotlightRules";
import { useIsMobile } from "@/composables/useIsMobile";
import { __, MARK, splitAround } from "@/utils/i18n";
import { formatModelId } from "@/utils/modelLabel";
import ShareBar from "./ShareBar.vue";
import Sparkline from "./Sparkline.vue";
import SpenderDetail from "./SpenderDetail.vue";
import SpendToolbar from "./SpendToolbar.vue";
import { formatCredits } from "./usageHelpers";
import {
	dailySeries,
	GROUP_META,
	meterParts,
	modelRows,
	reconcile,
	spenderRows,
} from "./usageMath";

// The narrowest width with room beside the table: 520px and under is a phone, as in the styles.
const PHONE_BELOW = 521;
const KIND_NAMES = {
	flow: () => __("Frappe Flow"),
	keys: () => __("API keys"),
	unassigned: () => __("Not tied to a member"),
};

const props = defineProps({
	window: { type: Object, required: true },
	// Last month's window, which has no counter to compare the rows with.
	previous: { type: Boolean, default: false },
	conversations: { type: Array, default: () => [] },
	conversationsLoading: { type: Boolean, default: false },
	// The list, or its next page, could not be loaded.
	conversationsFailed: { type: Boolean, default: false },
	// The selected person's conversations, costliest first; null while they load.
	personConversations: { type: Array, default: null },
	personConversationsFailed: { type: Boolean, default: false },
	hasMore: { type: Boolean, default: false },
	// get_flow_status, or null while unknown.
	flowState: { type: Object, default: null },
	// From get_flow_runs; null while they load.
	flowRuns: { type: Array, default: null },
	flowRunsFailed: { type: Boolean, default: false },
	membersAtLimitIds: { type: Array, default: () => [] },
});

const emit = defineEmits(["select-person", "select-conversation", "load-more", "retry-conversations"]);

const { isMobile } = useIsMobile(PHONE_BELOW);
const view = ref("spender");
const filter = ref(null);
const chosenKey = ref(null);

// The plan bar's groups, so the chips and its legend cannot disagree.
const groups = computed(() =>
	meterParts(
		{ spenders: props.window.spenders },
		{ flowConnected: Boolean(props.flowState?.using_fac_cloud) },
	),
);
const chips = computed(() => [{ key: null, label: __("All") }, ...groups.value]);
// A filter ends with its chip.
const chipFilter = computed(() =>
	groups.value.some((group) => group.key === filter.value) ? filter.value : null,
);
// Only the Spender view is filtered. The selection keeps to the chip in the other views.
const groupFilter = computed(() => (view.value === "spender" ? chipFilter.value : null));

const spenderName = ({ kind, full_name, user_id }) => KIND_NAMES[kind]?.() ?? (full_name || user_id);

const segment = ([group, value]) => ({
	key: group,
	value,
	token: GROUP_META[group].token,
	title: __("{0}: {1} credits", [GROUP_META[group].label(), formatCredits(value)]),
});

const spenders = computed(() =>
	spenderRows(props.window.spenders, chipFilter.value).map((row) => ({
		...row,
		name: spenderName(row.spender),
		token: GROUP_META[Object.keys(row.parts)[0]].token,
		segments: Object.entries(row.parts).map(segment),
		series: dailySeries(row.spender, props.window, chipFilter.value),
	})),
);

const models = computed(() =>
	modelRows(props.window.spenders).map(({ model, credits }) => ({
		key: model,
		name: formatModelId(model),
		credits,
		segments: [{ key: model, value: credits, token: "--ql-accent" }],
	})),
);

const rows = computed(() => (view.value === "model" ? models.value : spenders.value));

// A row is always selected, the first until another is chosen.
const selected = computed(
	() => spenders.value.find((row) => row.key === chosenKey.value) ?? spenders.value[0] ?? null,
);
const isSelected = (row) => Boolean(row.spender) && row.key === selected.value?.key;

const selectedPersonId = computed(() => selected.value?.spender.user_id ?? null);
// The parent loads their conversations, again for another window.
watch(
	[selectedPersonId, () => props.window.start],
	([userId]) => emit("select-person", userId),
	{ immediate: true },
);

const detail = computed(
	() =>
		selected.value && {
			spender: selected.value.spender,
			previous: props.previous,
			filtered: Boolean(groupFilter.value),
			conversations: props.personConversations,
			conversationsFailed: props.personConversationsFailed,
			flowRuns: props.flowRuns,
			flowRunsFailed: props.flowRunsFailed,
			membersAtLimitIds: props.membersAtLimitIds,
		},
);

const books = computed(() =>
	reconcile(props.previous ? { spenders: props.window.spenders } : props.window),
);
// A filtered table is compared with nothing: the counter has no groups.
const gap = computed(() => (!groupFilter.value && books.value.kind === "gap" ? books.value.gap : 0));
// Rows are recorded credits under a chip too, so this is said with or without one.
const isOver = computed(() => books.value.kind === "over");

const total = computed(() =>
	groupFilter.value ? rows.value.reduce((sum, row) => sum + row.credits, 0) : books.value.total,
);
const totalLabel = computed(() => {
	if (groupFilter.value) return __("{0} total", [GROUP_META[groupFilter.value].label()]);
	if (isOver.value) return __("Recorded since {0}", [formatResetDate(props.window.start)]);
	return __("Total");
});

const emptyText = computed(() => {
	if (rows.value.length || gap.value) return null;
	const start = formatResetDate(props.window.start);
	const group = groupFilter.value && GROUP_META[groupFilter.value].label();
	if (!props.previous) {
		return group
			? __("No {0} credits used since {1}", [group, start])
			: __("No credits used since {0}", [start]);
	}
	const end = formatResetDate(props.window.end);
	return group
		? __("No {0} credits used between {1} and {2}", [group, start, end])
		: __("No credits used between {0} and {1}", [start, end]);
});

// The last column is the credits; a phone has only the name beside it.
const showSpark = computed(() => view.value === "spender" && !isMobile.value);
const columns = computed(() => {
	if (isMobile.value) return 2;
	return showSpark.value ? 4 : 3;
});
// Spenders are measured against the biggest, models against the whole.
const shareMax = computed(() =>
	view.value === "model" ? total.value : (spenders.value[0]?.credits ?? 0),
);

const flowOffer = splitAround(
	__("Flow isn't using FAC Cloud. {0} to run Flow's agents on the same credits.", [MARK]),
);
</script>

<style scoped>
/* The panel drops below the table once it would be narrower than its basis. */
.spend {
	display: flex;
	flex-wrap: wrap;
	align-items: flex-start;
	gap: 1rem;
	margin-bottom: 1.5rem;
}

.spend-card,
.spend-side {
	min-width: 0;
	background: var(--ql-surface);
	border: 1px solid var(--ql-border);
	border-radius: 0.75rem;
	padding: 1.25rem;
}

.spend-card {
	flex: 2 1 28rem;
}

.spend-side {
	flex: 1 1 17rem;
}

/* The conversations sit in this card, not in one of their own. */
.spend-card :deep(.conversation-list-card) {
	border: none;
	border-radius: 0;
}

/* Fixed, so a long name wraps in its column instead of widening the table past the card. */
.spend-table {
	width: 100%;
	table-layout: fixed;
	border-collapse: collapse;
	font-size: 0.875rem;
	color: var(--ql-text);
}

.spend-table th,
.spend-table td {
	padding: 0.625rem;
	text-align: left;
	border-bottom: 1px solid var(--ql-border);
}

.spend-table thead th {
	font-size: 0.75rem;
	font-weight: 600;
	color: var(--ql-text-muted);
}

.spend-table tfoot th,
.spend-table tfoot td {
	font-weight: 700;
	border-bottom: none;
}

.col-name {
	width: 32%;
}

.col-spark {
	width: 120px;
}

.col-credits {
	width: 96px;
	white-space: nowrap;
	font-variant-numeric: tabular-nums;
}

.spend-table .col-credits {
	text-align: right;
}

.cell-name {
	font-weight: 500;
	overflow-wrap: anywhere;
}

.spend-row {
	cursor: pointer;
}

.spend-row:hover {
	background: var(--ql-subtle);
}

.spend-row.selected {
	background: var(--ql-accent-soft);
}

/* The dot stays beside the name's first line, however the name wraps. */
.name-line {
	display: flex;
	align-items: baseline;
	gap: 0.5rem;
}

.row-name {
	min-width: 0;
	padding: 0;
	border: none;
	background: none;
	font: inherit;
	color: inherit;
	text-align: left;
	overflow-wrap: anywhere;
	cursor: pointer;
}

.detail-row td {
	background: var(--ql-subtle);
}

.dot {
	flex-shrink: 0;
	width: 10px;
	height: 10px;
	border-radius: 3px;
}

.spend-empty,
.spend-note {
	margin: 0.875rem 0 0;
	font-size: 0.875rem;
	color: var(--ql-text-secondary);
}

.spend-link {
	font-weight: 600;
	color: var(--ql-accent);
}

.spend-retry {
	padding: 0;
	border: none;
	background: none;
	font: inherit;
	font-weight: 600;
	color: var(--ql-accent);
	cursor: pointer;
}

@media (max-width: 520px) {
	.spend-card {
		padding: 0.875rem;
	}

	.col-name {
		width: auto;
	}

	.col-credits {
		width: 84px;
	}

	.spend-table th,
	.spend-table td {
		padding-left: 0.375rem;
		padding-right: 0.375rem;
	}
}
</style>
