<template>
	<router-link
		v-if="visible"
		:to="{ name: 'connections-flow' }"
		class="flow-row"
		:class="{ 'needs-attention': state === 'paused' }"
		data-test="flow-row"
	>
		<span class="flow-row__logo" aria-hidden="true"><span class="lucide-zap" /></span>
		<span class="flow-row__text">
			<span class="flow-row__identity">
				<span class="flow-row__name">{{ __("Frappe Flow") }}</span>
				<Badge v-if="chip" :theme="chip.theme" size="sm" data-test="flow-row-chip">{{ chip.label }}</Badge>
			</span>
			<span class="flow-row__meta" data-test="flow-row-meta">{{ meta }}</span>
		</span>
		<span class="flow-row__action">{{ state === "ready" ? __("Set up") : __("Manage") }}</span>
		<span class="lucide-chevron-right flow-row__chevron" aria-hidden="true" />
	</router-link>
</template>

<script setup>
import { computed, ref, watch } from "vue";
import { Badge } from "frappe-ui";
import { loadFlowCredits, useFlowStatus } from "@/composables/useFlowStatus";
import { useUserStore } from "@/stores/userStore";
import { __ } from "@/utils/i18n";
import { chipFor, flowState } from "../flow/flowState";

// Flow sits above the connected apps, for the admins of a site where Flow is installed. The
// status endpoint is System Manager only, so no one else asks it.
const userStore = useUserStore();
const { status, hasFlow, loadFlowStatus } = useFlowStatus();
const usage = ref(null);

watch(
	() => userStore.isAdmin,
	async (isAdmin) => {
		if (!isAdmin) return;
		await loadFlowStatus();
		if (status.value?.using_fac_cloud) usage.value = (await loadFlowCredits()).flow;
	},
	{ immediate: true }
);

const visible = computed(() => userStore.isAdmin && hasFlow.value);
const registered = computed(
	() => userStore.registrationStatus !== "not_registered" && status.value?.registered !== false
);
const state = computed(() => flowState(status.value, registered.value, usage.value));
const chip = computed(() => chipFor(state.value));
const meta = computed(() =>
	usage.value?.connected
		? __("{0} credits used this month", [
				Number(usage.value.credits_used || 0).toLocaleString(undefined, { maximumFractionDigits: 1 }),
			])
		: __("Run Flow's AI on this site's FAC Cloud credits.")
);
</script>

<style scoped>
.flow-row {
	display: flex;
	align-items: center;
	gap: var(--ql-space-3);
	padding: var(--ql-space-4);
	border: 1px solid var(--ql-border);
	border-radius: 14px;
	background: var(--ql-surface);
	color: inherit;
	text-decoration: none;
	transition: background-color 0.15s ease;
}

.flow-row:hover {
	background: var(--ql-subtle);
}

.flow-row:focus-visible {
	outline: 2px solid var(--ql-accent);
	outline-offset: 2px;
}

.flow-row.needs-attention {
	border-color: color-mix(in srgb, var(--ql-warning) 45%, var(--ql-border));
}

.flow-row__logo {
	display: flex;
	flex-shrink: 0;
	align-items: center;
	justify-content: center;
	width: 40px;
	height: 40px;
	border-radius: var(--ql-radius-md);
	background: var(--ql-subtle);
	color: var(--ql-text);
	font-size: 20px;
}

.flow-row__text {
	display: flex;
	flex: 1;
	flex-direction: column;
	gap: 2px;
	min-width: 0;
}

.flow-row__identity {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 4px var(--ql-space-2);
}

.flow-row__name {
	font-size: 15px;
	font-weight: 600;
	line-height: 1.35;
	color: var(--ql-text);
}

.flow-row__meta {
	font-size: 12.5px;
	line-height: 1.45;
	color: var(--ql-text-secondary);
}

.flow-row__action {
	flex-shrink: 0;
	font-size: 0.8125rem;
	font-weight: 600;
	color: var(--ql-accent);
}

.flow-row__chevron {
	flex-shrink: 0;
	color: var(--ql-text-secondary);
}
</style>
