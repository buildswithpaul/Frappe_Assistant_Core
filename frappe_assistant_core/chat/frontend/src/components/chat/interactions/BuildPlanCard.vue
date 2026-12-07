<template>
	<InteractionShell
		class="plan-card"
		:class="{ 'plan-decided': decided }"
		:title="__('Build plan')"
		:subtitle="countLabel"
		:app="site"
		:risk="risk"
		:decided="decided"
	>
		<div class="plan-body">
			<PlanChanges :summary="plan.summary" :changes="plan.changes" />

			<MockupFrame v-if="plan.mockupHtml" class="plan-mockup" :html="plan.mockupHtml" :title="__('Mockup')" />
		</div>

		<template #actions>
			<Button
				class="ql-btn-reject"
				variant="subtle"
				:loading="clicked === 'reject' && submitting"
				:disabled="locked"
				@click="askForChanges"
			>
				{{ __("Ask for changes") }}
			</Button>
			<Button
				class="ql-btn-approve"
				variant="solid"
				theme="gray"
				:loading="clicked === 'approve' && submitting"
				:disabled="locked"
				@click="approve"
			>
				{{ __("Approve plan") }}
			</Button>
		</template>
	</InteractionShell>
</template>

<script setup>
import { computed, ref } from "vue";

import { __ } from "@/utils/i18n";
import { Button } from "@/ui/fui";
import { setupRisk, siteApp } from "./approvalFrame";
import { approvalResponses, planOf } from "./buildPlan";
import InteractionShell from "./InteractionShell.vue";
import PlanChanges from "./PlanChanges.vue";
import MockupFrame from "./mockup/MockupFrame.vue";
import { useDecisionClaim } from "./useDecisionClaim";

const props = defineProps({
	block: { type: Object, required: true },
	submitting: { type: Boolean, default: false },
});
const emit = defineEmits(["approve", "ask-for-changes"]);

const plan = computed(() => planOf(props.block));
const decided = computed(() => Boolean(props.block.decision));
const locked = computed(() => props.submitting || decided.value);

// A build plan changes this site's setup.
const site = siteApp();
const risk = setupRisk();

const countLabel = computed(() => {
	const n = plan.value.changes.length;
	return n === 1 ? __("1 change") : __("{0} changes", [n]);
});

const claimDecision = useDecisionClaim();
// Which button was pressed: only that one shows the spinner while the answer is sent.
const clicked = ref(null);

function approve() {
	if (!claimDecision()) return;
	clicked.value = "approve";
	emit("approve", props.block.id, approvalResponses(props.block));
}

function askForChanges() {
	if (!claimDecision()) return;
	clicked.value = "reject";
	emit("ask-for-changes");
}
</script>

<style scoped>
.plan-body {
	display: flex;
	flex-direction: column;
	gap: 12px;
	padding: 0 16px 12px;
}

.plan-mockup {
	display: block;
	width: 100%;
}
</style>

<style scoped src="./decisionButtons.css"></style>
