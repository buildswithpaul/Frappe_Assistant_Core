<template>
	<div :class="['flow-settings', FUI_SCOPE]">
		<h2 class="flow-title">{{ __("Flow") }}</h2>

		<p v-if="loading" class="flow-text" data-test="flow-loading">{{ __("Loading...") }}</p>

		<template v-else-if="status?.flow">
			<section v-if="notRegistered" class="flow-card" data-test="flow-unregistered">
				<p class="flow-text">
					{{ __("FAC Cloud powers Flow's models. Register this site with FAC Cloud first, then come back here to turn it on.") }}
				</p>
				<Button variant="solid" data-test="flow-register" @click="router.push('/chat')">
					{{ __("Register this site") }}
				</Button>
			</section>

			<section v-else-if="status.using_fac_cloud" class="flow-card" data-test="flow-active">
				<p class="flow-text">{{ __("Flow is using FAC Cloud for its models.") }}</p>
				<FlowUsageNotice :flow="flowUsage" />
				<p class="flow-note" data-test="flow-note">
					{{ __("Everyone on this site uses the same credits. Connected apps in Flow need a FAC Chat seat.") }}
				</p>
				<div class="flow-actions">
					<Button variant="solid" data-test="flow-buy" @click="router.push({ name: 'settings-billing' })">
						{{ __("Buy credits / Choose a plan") }}
					</Button>
					<Button v-if="!confirmingStop" variant="subtle" theme="red" data-test="flow-stop" @click="confirmingStop = true">
						{{ __("Stop using FAC Cloud in Flow") }}
					</Button>
				</div>
				<div v-if="confirmingStop" class="flow-confirm" role="alertdialog" data-test="flow-stop-prompt">
					<p class="flow-text">
						{{ __("Stop using FAC Cloud in Flow? Flow loses FAC Cloud's models, and the key it was given is revoked.") }}
					</p>
					<div class="flow-actions">
						<Button variant="subtle" :disabled="busy" data-test="flow-stop-cancel" @click="confirmingStop = false">
							{{ __("Cancel") }}
						</Button>
						<Button variant="solid" theme="red" :loading="busy" data-test="flow-stop-confirm" @click="stopUsing">
							{{ __("Stop using FAC Cloud in Flow") }}
						</Button>
					</div>
				</div>
			</section>

			<section v-else-if="status.other_server" class="flow-card" role="note" data-test="flow-other-server">
				<p class="flow-text">
					{{ __("Flow already uses another OpenAI-compatible server. Remove it in Flow's model settings first, then FAC Cloud can be turned on here.") }}
				</p>
			</section>

			<section v-else class="flow-card" data-test="flow-ready">
				<p class="flow-text">
					{{ __("Turn on FAC Cloud in Flow and Flow's Assistant chats on FAC Cloud's auto model, while its fast model becomes Flow's Helper Model. Both use this site's FAC credits.") }}
				</p>
				<Button variant="solid" :loading="busy" data-test="flow-enable" @click="enableFacCloud">
					{{ __("Enable FAC Cloud in Flow") }}
				</Button>
			</section>
		</template>
	</div>
</template>

<script setup>
import { computed, onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import { Button } from "frappe-ui";
import { api } from "@/api/client";
import { FUI_SCOPE } from "@/constants/frappeUiScope";
import { useFlowStatus } from "@/composables/useFlowStatus";
import { useToast } from "@/composables/useToast";
import { useUserStore } from "@/stores/userStore";
import "@/styles/fui.js";
import { __ } from "@/utils/i18n";
import FlowUsageNotice from "./billing/FlowUsageNotice.vue";

const router = useRouter();
const userStore = useUserStore();
const { showError, showSuccess } = useToast();
const { status, loadFlowStatus } = useFlowStatus();

const loading = ref(true);
const busy = ref(false);
const confirmingStop = ref(false);
const flowUsage = ref(null);

const notRegistered = computed(
	() => userStore.registrationStatus === "not_registered" || status.value?.registered === false
);

async function refresh() {
	await loadFlowStatus({ force: true });
	// Credits and usage live in the billing dashboard (Flow's share is its `usage.flow`).
	if (status.value?.using_fac_cloud) {
		try {
			flowUsage.value = (await api.billing.getDashboard())?.usage?.flow ?? null;
		} catch {
			flowUsage.value = null;
		}
	}
}

onMounted(async () => {
	await userStore.ensureLoaded();
	await refresh();
	loading.value = false;
	// A site without Flow never sees this page, even by a typed address.
	if (!status.value?.flow) router.replace("/settings/profile");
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
		confirmingStop.value = false;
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

.flow-title {
	margin: 0;
	font-size: 18px;
	font-weight: 700;
	color: var(--ql-text);
}

.flow-card {
	display: flex;
	flex-direction: column;
	gap: 12px;
	padding: 16px;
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

.flow-actions {
	display: flex;
	flex-wrap: wrap;
	gap: 8px;
}

.flow-confirm {
	display: flex;
	flex-direction: column;
	gap: 8px;
	padding-top: 12px;
	border-top: 1px solid var(--ql-border);
}
</style>
