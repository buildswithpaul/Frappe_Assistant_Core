<template>
	<aside class="connected-overview" data-test="connected-overview">
		<!-- Counts of nothing say nothing: before the list loads, or with nothing connected. -->
		<template v-if="ready && rows.length">
			<section class="overview-card" data-test="at-a-glance">
				<h3 class="overview-card__heading">{{ __("At a glance") }}</h3>
				<dl class="overview-stats">
					<div v-for="item in stats" :key="item.key" class="overview-stats__item" :data-test="`stat-${item.key}`">
						<dt class="overview-stats__label">{{ item.label }}</dt>
						<dd class="overview-stats__value" :class="{ 'is-warning': item.warning }">{{ item.value }}</dd>
					</div>
				</dl>
			</section>

			<section class="overview-card" data-test="carries">
				<h3 class="overview-card__heading">
					<span class="lucide-sliders-horizontal overview-card__icon" aria-hidden="true" />
					{{ __("What FAC carries") }}
				</h3>
				<p class="overview-card__text">{{ carriesText }}</p>
				<p class="overview-card__text">
					{{ __("Turning off the ones you never use makes answers faster and cheaper.") }}
				</p>
				<button type="button" class="overview-card__link" data-test="fine-tune" @click="emit('fine-tune')">
					{{ __("Fine-tune tools") }}
					<span class="lucide-chevron-right overview-card__icon" aria-hidden="true" />
				</button>
			</section>
		</template>

		<ExternalClientsPanel :endpoint-url="endpointUrl" />
	</aside>
</template>

<script setup>
import { computed } from "vue";
import { __ } from "@/utils/i18n";
import ExternalClientsPanel from "./ExternalClientsPanel.vue";
import { capabilityCounts } from "./detail/capabilityCounts";
import { isEnabled, needsAttention } from "./detail/connectionStatus";

// The Connected tab's right-hand column: what the person has connected, what that adds to every
// conversation, and how other apps reach this site.
const props = defineProps({
	// groupConnections() entries: a group per multi-app connector, a row for everything else.
	entries: { type: Array, required: true },
	// False until the list has loaded: counts of nothing would be a false claim.
	ready: { type: Boolean, default: false },
	endpointUrl: { type: String, default: "" },
});

const emit = defineEmits(["fine-tune"]);

const rows = computed(() => props.entries.flatMap((entry) => (entry.kind === "group" ? entry.rows : [entry.row])));

const toolCount = (row) => capabilityCounts(row).find((item) => item.key === "tools").count;

// Every switched-on app's tools reach each conversation. One unmeasured app (AR has not probed it
// yet) makes any total an undercount, so then there is no number at all. The exception is the
// managed site row: AR leaves its counts null until something probes it, which on a fresh
// connection is never, so the total sums what is measured and is worded as a part, never the whole.
const toolTotal = computed(() => {
	const enabled = rows.value.filter(isEnabled);
	if (enabled.some((row) => !row.managed && toolCount(row) === null)) return { count: null, partial: false };
	const partial = enabled.some((row) => row.managed && toolCount(row) === null);
	const count = enabled.reduce((sum, row) => sum + (toolCount(row) ?? 0), 0);
	return { count: partial && count === 0 ? null : count, partial };
});

const stats = computed(() => {
	const apps = rows.value.length;
	const signIns = props.entries.length;
	const needsYou = props.entries.filter((entry) =>
		(entry.kind === "group" ? entry.rows : [entry.row]).some(needsAttention),
	).length;
	const { count: tools, partial } = toolTotal.value;
	const toolsLabel = partial
		? tools === 1
			? __("tool from apps")
			: __("tools from apps")
		: tools === 1
			? __("tool")
			: __("tools");
	return [
		{ key: "apps", value: apps, label: apps === 1 ? __("app") : __("apps") },
		{ key: "sign-ins", value: signIns, label: signIns === 1 ? __("sign-in") : __("sign-ins") },
		...(tools === null ? [] : [{ key: "tools", value: tools, label: toolsLabel }]),
		{ key: "needs-you", value: needsYou, label: __("needs you"), warning: needsYou > 0 },
	];
});

const carriesText = computed(() => {
	const { count: tools, partial } = toolTotal.value;
	if (tools === null) {
		return partial
			? __("This site's own tools reach every conversation.")
			: __("Tools from your apps reach every conversation.");
	}
	if (partial) {
		if (tools === 1) return __("1 tool from your apps, plus this site's own, reaches every conversation.");
		return __("{0} tools from your apps, plus this site's own, reach every conversation.", [tools]);
	}
	if (tools === 1) return __("1 tool from your apps reaches every conversation.");
	return __("{0} tools from your apps reach every conversation.", [tools]);
});
</script>

<style scoped>
.connected-overview {
	display: flex;
	flex-direction: column;
	gap: 14px;
	min-width: 0;
}

.overview-card {
	padding: var(--ql-space-4);
	border: 1px solid var(--ql-border);
	border-radius: 14px;
	background: var(--ql-surface);
}

.overview-card__heading {
	display: flex;
	align-items: center;
	gap: 6px;
	margin: 0 0 10px;
	font-size: 13px;
	font-weight: 600;
	color: var(--ql-text-secondary);
}

.overview-card__icon {
	font-size: 14px;
}

.overview-card__text {
	margin: 0 0 6px;
	font-size: 13px;
	line-height: 1.5;
	color: var(--ql-text-secondary);
}

.overview-card__link {
	display: inline-flex;
	align-items: center;
	gap: 4px;
	margin-top: 4px;
	padding: 0;
	border: 0;
	background: none;
	font: inherit;
	font-size: 13px;
	font-weight: 500;
	color: var(--ql-accent);
	cursor: pointer;
}

.overview-card__link:hover {
	text-decoration: underline;
}

.overview-card__link:focus-visible {
	outline: 2px solid var(--ql-accent);
	outline-offset: 2px;
	border-radius: var(--ql-radius-sm);
}

/* Each stat as wide as its words, so four fit the 320px column on one line each. */
.overview-stats {
	display: flex;
	flex-wrap: wrap;
	gap: 8px 0;
	margin: 0;
}

/* The label comes first for a screen reader ("apps, 4"); the number stands on top for the eye. */
.overview-stats__item {
	display: flex;
	flex: 1 1 auto;
	flex-direction: column-reverse;
	justify-content: flex-end;
	padding: 2px 12px;
	border-left: 1px solid var(--ql-border);
}

.overview-stats__item:first-child {
	padding-left: 0;
	border-left: 0;
}

.overview-stats__value {
	margin: 0;
	font-family: var(--ql-font-display, Georgia, "Source Serif 4", serif);
	font-size: 22px;
	font-weight: 600;
	line-height: 1.1;
	color: var(--ql-text);
}

.overview-stats__value.is-warning {
	color: color-mix(in srgb, var(--ql-warning) 65%, var(--ql-text));
}

.overview-stats__label {
	font-size: 12px;
	white-space: nowrap;
	color: var(--ql-text-secondary);
}
</style>
