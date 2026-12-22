<template>
	<div :class="['flow-settings', FUI_SCOPE]">
		<router-link class="flow-back" data-test="flow-back" :to="{ name: 'connections' }">
			&larr; {{ __("Connections") }}
		</router-link>

		<header class="flow-head">
			<span class="flow-head__logo" aria-hidden="true"><span class="lucide-zap" /></span>
			<div class="flow-head__text">
				<div class="flow-head__line">
					<h2 class="flow-head__name">{{ __("Frappe Flow") }}</h2>
					<Badge v-if="chip" :theme="chip.theme" size="sm" data-test="flow-chip">{{ chip.label }}</Badge>
				</div>
				<p class="flow-text">{{ __("Run Flow's AI on this site's FAC Cloud credits.") }}</p>
			</div>
			<Button v-if="isOn" variant="solid" data-test="flow-buy" @click="router.push({ name: 'settings-billing' })">
				{{ __("Buy credits") }}
			</Button>
		</header>

		<p v-if="loading" class="flow-text" data-test="flow-loading">{{ __("Loading...") }}</p>

		<div v-else-if="status?.flow" class="flow-columns" :data-test="CARD_TEST[state]">
			<div class="flow-main">
				<FlowCreditsCard v-if="isOn" :flow="credits.flow" :plan="credits.plan" :bought="credits.bought" />

				<FlowCard v-else :title="__('Set it up')">
					<FlowSetupSteps
						:registered="state !== 'not_connected'"
						:other-server="state === 'other_server'"
						:busy="busy"
						@register="router.push('/chat')"
						@enable="enableFacCloud"
					/>
				</FlowCard>

				<FlowCapabilities :on="isOn" />

				<FlowAutomations
					v-if="showAutomations"
					:states="status.automations"
					:saving="saving"
					@toggle="toggleAutomation"
				/>
			</div>

			<aside class="flow-side">
				<template v-if="isOn">
					<FlowCard :title="__('Models')">
						<dl class="flow-models" data-test="flow-models">
							<dt>{{ __("Assistant") }}</dt>
							<dd>{{ status.models?.chat || __("FAC Cloud") }}</dd>
							<dt>{{ __("Quick tasks") }}</dt>
							<dd>{{ status.models?.helper || __("FAC Cloud") }}</dd>
						</dl>
					</FlowCard>
					<FlowCard :title="__('Disconnect')">
						<FlowStopAction :busy="busy" :other-model="Boolean(status.other_model)" @stop="stopUsing" />
					</FlowCard>
				</template>
				<FlowCard v-else :title="__('Credits')">
					<p class="flow-text">
						{{ __("Flow shares this site's FAC credits. Everyone on this site uses the same ones.") }}
					</p>
				</FlowCard>
			</aside>
		</div>
	</div>
</template>

<script setup>
import { computed, onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import { Badge, Button } from "frappe-ui";
import { api } from "@/api/client";
import { FUI_SCOPE } from "@/constants/frappeUiScope";
import { loadFlowCredits, useFlowStatus } from "@/composables/useFlowStatus";
import { useToast } from "@/composables/useToast";
import { useUserStore } from "@/stores/userStore";
import "@/styles/fui.js";
import { __ } from "@/utils/i18n";
import FlowAutomations from "./flow/FlowAutomations.vue";
import FlowCapabilities from "./flow/FlowCapabilities.vue";
import FlowCard from "./flow/FlowCard.vue";
import FlowCreditsCard from "./flow/FlowCreditsCard.vue";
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
const saving = ref(null);
const credits = ref({ flow: null, plan: null, bought: 0 });

const notRegistered = computed(
	() => userStore.registrationStatus === "not_registered" || status.value?.registered === false
);
const state = computed(() => flowState(status.value, !notRegistered.value, credits.value.flow));
const isOn = computed(() => state.value === "on" || state.value === "paused");
const chip = computed(() => (loading.value || !status.value?.flow ? null : chipFor(state.value)));
// Also once FAC Cloud is stopped, while one is still on: otherwise only Desk could switch it off.
const showAutomations = computed(() => {
	const states = Object.values(status.value?.automations ?? {});
	return states.length > 0 && (isOn.value || states.some(Boolean));
});

async function refresh() {
	await loadFlowStatus({ force: true });
	// Credits and usage live in the billing dashboard (Flow's share is its `usage.flow`).
	if (status.value?.using_fac_cloud) credits.value = await loadFlowCredits();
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

async function toggleAutomation(field, enabled) {
	saving.value = field;
	try {
		await api.flow.setTrigger(field, enabled);
	} catch (e) {
		showError(e?.message || __("Could not change that automation."));
	} finally {
		// The server's answer, whether or not the change was saved.
		await loadFlowStatus({ force: true });
		saving.value = null;
	}
}
</script>

<style scoped>
.flow-settings {
	display: flex;
	flex-direction: column;
	gap: var(--ql-space-4);
	width: 100%;
	padding: var(--ql-space-6);
}

.flow-back {
	align-self: flex-start;
	font-size: 0.8125rem;
	color: var(--ql-text-secondary);
	text-decoration: none;
}

.flow-back:hover {
	color: var(--ql-accent);
}

.flow-head {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: var(--ql-space-3);
}

.flow-head__logo {
	display: flex;
	flex-shrink: 0;
	align-items: center;
	justify-content: center;
	width: 48px;
	height: 48px;
	border-radius: var(--ql-radius-md);
	background: var(--ql-subtle);
	color: var(--ql-text);
	font-size: 24px;
}

.flow-head__text {
	display: flex;
	flex: 1;
	flex-direction: column;
	gap: 2px;
	min-width: 12rem;
}

.flow-head__line {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: var(--ql-space-2);
}

.flow-head__name {
	margin: 0;
	font-size: 1.125rem;
	font-weight: 700;
	color: var(--ql-text);
}

.flow-text {
	margin: 0;
	font-size: 0.8125rem;
	line-height: 1.5;
	color: var(--ql-text-secondary);
}

.flow-columns {
	display: grid;
	grid-template-columns: minmax(0, 1fr);
	gap: var(--ql-space-6);
	align-items: start;
}

.flow-main,
.flow-side {
	display: flex;
	flex-direction: column;
	gap: var(--ql-space-4);
	min-width: 0;
}

.flow-models {
	display: grid;
	grid-template-columns: auto minmax(0, 1fr);
	gap: var(--ql-space-2) var(--ql-space-4);
	margin: 0;
	font-size: 0.8125rem;
}

.flow-models dt {
	color: var(--ql-text-secondary);
}

.flow-models dd {
	margin: 0;
	text-align: right;
	font-weight: 600;
	color: var(--ql-text);
}

/* The same split as a connection's page: below 1100px the side column follows. */
@media (min-width: 1100px) {
	.flow-columns {
		grid-template-columns: minmax(0, 1fr) 320px;
	}
}

@media (max-width: 640px) {
	.flow-settings {
		padding: var(--ql-space-4);
	}
}
</style>
