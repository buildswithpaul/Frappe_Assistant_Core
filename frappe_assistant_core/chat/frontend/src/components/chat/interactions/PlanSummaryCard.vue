<template>
	<InteractionShell
		class="plan-card plan-decided"
		:title="__('Build plan')"
		:subtitle="__('Auto-approve is on, so FACO is building this without asking. Publishing still asks.')"
		:app="site"
		decided
	>
		<div class="plan-body">
			<PlanChanges :summary="plan.summary" :changes="plan.changes" />
		</div>
	</InteractionShell>
</template>

<script setup>
import { __ } from "@/utils/i18n";
import { siteApp } from "./approvalFrame";
import InteractionShell from "./InteractionShell.vue";
import PlanChanges from "./PlanChanges.vue";

// The plan from autoApprovedPlan(): `{summary, changes}`.
defineProps({ plan: { type: Object, required: true } });

const site = siteApp();
</script>

<style scoped>
.plan-body {
	padding: 0 16px 12px;
}
</style>
