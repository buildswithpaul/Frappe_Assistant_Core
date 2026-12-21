<template>
	<div :class="['flow-settings', FUI_SCOPE]">
		<router-link class="flow-back" data-test="flow-back" :to="{ name: 'connections' }">
			&larr; {{ __("Connections") }}
		</router-link>
		<div class="flow-head">
			<h2 class="flow-title">{{ __("Flow") }}</h2>
			<Badge v-if="chip" :theme="chip.theme" size="md" data-test="flow-chip">{{ chip.label }}</Badge>
		</div>

		<p v-if="loading" class="flow-text" data-test="flow-loading">{{ __("Loading...") }}</p>

		<section
			v-else-if="status?.flow"
			class="flow-card"
			:data-test="CARD_TEST[state]"
		>
			<p class="flow-text">
				{{ __("Run Flow's AI on FAC Cloud. Flow then shares this site's FAC credits, with nothing else to set up.") }}
			</p>

			<FlowSetupSteps
				:registered="state !== 'not_connected'"
				:on="isOn"
				:other-server="state === 'other_server'"
				:busy="busy"
				:models="status.models"
				@register="router.push('/chat')"
				@enable="enableFacCloud"
			/>

			<template v-if="isOn">
				<div class="flow-usage">
					<FlowUsageNotice :flow="flowUsage" />
					<p class="flow-note" data-test="flow-note">
						{{ __("Everyone on this site uses the same credits. Connected apps in Flow need a FAC Chat seat.") }}
					</p>
					<Button variant="ghost" data-test="flow-buy" @click="router.push({ name: 'settings-billing' })">
						{{ __("Buy credits") }}
					</Button>
				</div>
				<FlowStopAction :busy="busy" @stop="stopUsing" />
			</template>
		</section>
	</div>
</template>

<script setup>
import { computed, onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import { Badge, Button } from "frappe-ui";
import { api } from "@/api/client";
import { FUI_SCOPE } from "@/constants/frappeUiScope";
import { loadFlowUsage, useFlowStatus } from "@/composables/useFlowStatus";
import { useToast } from "@/composables/useToast";
import { useUserStore } from "@/stores/userStore";
import "@/styles/fui.js";
import { __ } from "@/utils/i18n";
import FlowUsageNotice from "./billing/FlowUsageNotice.vue";
import FlowSetupSteps from "./flow/FlowSetupSteps.vue";
import FlowStopAction from "./flow/FlowStopAction.vue";
import { chipFor, flowState } from "./flow/flowState";

// Each state's hook for the specs.
const CARD_TEST = {
	not_connected: "flow-unregistered",
	ready: "flow-ready",
	on: "flow-active",
	paused: "flow-active",
	other_server: "flow-other",
};

const router = useRouter();
const userStore = useUserStore();
const { showError, showSuccess } = useToast();
const { status, loadFlowStatus } = useFlowStatus();

const loading = ref(true);
const busy = ref(false);
const flowUsage = ref(null);

const notRegistered = computed(
	() => userStore.registrationStatus === "not_registered" || status.value?.registered === false
);
const state = computed(() => flowState(status.value, !notRegistered.value, flowUsage.value));
const isOn = computed(() => state.value === "on" || state.value === "paused");
const chip = computed(() => (loading.value || !status.value?.flow ? null : chipFor(state.value)));

async function refresh() {
	await loadFlowStatus({ force: true });
	// Credits and usage live in the billing dashboard (Flow's share is its `usage.flow`).
	if (status.value?.using_fac_cloud) flowUsage.value = await loadFlowUsage();
}

onMounted(async () => {
	await userStore.ensureLoaded();
	await refresh();
	loading.value = false;
	// A site without Flow never sees this page, even by a typed address.
	if (!status.value?.flow) router.replace({ name: "connections" });
});

async function enableFacCloud() {
	busy.value = true;
	try {
		await api.flow.enable();
		showSuccess(__("FAC Cloud is now Flow's model provider."));
		await refresh();
	} catch (e) {
		showError(e?.message || __("Could not turn on FAC Cloud in Flow."));
	} finally {
		busy.value = false;
	}
}

async function stopUsing() {
	busy.value = true;
	try {
		await api.flow.stop();
		showSuccess(__("Flow no longer uses FAC Cloud."));
		await refresh();
	} catch (e) {
		showError(e?.message || __("Could not stop using FAC Cloud in Flow."));
	} finally {
		busy.value = false;
	}
}
</script>

<style scoped>
.flow-settings {
	display: flex;
	flex-direction: column;
	gap: 16px;
	max-width: 640px;
}

.flow-back {
	align-self: flex-start;
	font-size: 13px;
	color: var(--ql-text-secondary);
	text-decoration: none;
}

.flow-back:hover {
	color: var(--ql-accent);
}

.flow-head {
	display: flex;
	flex-wrap: wrap;
	gap: 8px 12px;
	align-items: center;
}

.flow-title {
	margin: 0;
	font-size: 18px;
	font-weight: 700;
	color: var(--ql-text);
}

.flow-card {
	display: flex;
	flex-direction: column;
	gap: 20px;
	padding: 20px;
	border: 1px solid var(--ql-border);
	border-radius: var(--ql-radius-lg);
	background: var(--ql-bg);
}

.flow-text,
.flow-note {
	margin: 0;
	font-size: 13px;
	line-height: 1.5;
	color: var(--ql-text-secondary);
}

.flow-usage {
	display: flex;
	flex-direction: column;
	gap: 8px;
	align-items: flex-start;
	padding-top: 16px;
	border-top: 1px solid var(--ql-border);
}

.flow-usage :deep(.flow-notice) {
	align-self: stretch;
	margin-bottom: 0;
}

@media (max-width: 480px) {
	.flow-card {
		padding: 16px;
	}
}
</style>
