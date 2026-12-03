<template>
	<div v-if="reviewing" class="batch-review">
		<InteractionCard
			v-for="block in blocks"
			:key="block.id"
			:block="block"
			@approve="(blockId, responses) => emit('approve', blockId, responses)"
			@reject="(blockId, responses) => emit('reject', blockId, responses)"
		/>
	</div>

	<InteractionShell
		v-else
		class="batched-approval"
		:title="__('{0} changes to approve', [blocks.length])"
		:subtitle="__('FACO wants to make these changes together.')"
		:app="site"
		:risk="risk"
		:decided="allDecided"
	>
		<ul class="bac-list">
			<li v-for="row in rows" :key="row.block.id" class="bac-item" :data-interaction-id="row.block.id">
				<span class="bac-text">{{ row.title }}</span>
				<span v-if="row.block.decision" class="bac-decision">{{ decisionLabel(row.block) }}</span>
				<span v-else class="bac-verb">{{ row.verb }}</span>
			</li>
		</ul>

		<template #actions-start>
			<span v-if="allDecided" class="bac-status" role="status">
				{{ submitting ? __("Submitting…") : __("Decided") }}
			</span>
			<Button v-else class="bac-review" variant="ghost" size="sm" :disabled="submitting" @click="reviewing = true">
				{{ __("Review each") }}
			</Button>
		</template>
		<template v-if="!allDecided" #actions>
			<Button class="ql-btn-reject" variant="subtle" :disabled="submitting" @click="decideAll('reject')">
				{{ __("Reject all") }}
			</Button>
			<Button
				class="ql-btn-approve"
				variant="solid"
				:class="{ 'is-destructive': destructive }"
				:theme="destructive ? 'red' : 'gray'"
				:disabled="submitting"
				@click="decideAll('approve')"
			>
				{{ __("Approve all") }}
			</Button>
		</template>
	</InteractionShell>
</template>

<script setup>
import { computed, ref } from "vue";
import { __ } from "@/utils/i18n";
import { Button } from "@/ui/fui";
import InteractionCard from "../InteractionCard.vue";
import InteractionShell from "./InteractionShell.vue";
import { frameFor, reviewRisk, siteApp } from "./approvalFrame";
import { useDecisionClaim } from "./useDecisionClaim";

const props = defineProps({
	// Waiting R2 approvals on one message (see findApprovalBatch), in the order AR asked.
	blocks: { type: Array, required: true },
	submitting: { type: Boolean, default: false },
});
const emit = defineEmits(["approve", "reject"]);

// "Review each" hands every write to its own card; there is no folding back mid-decision.
const reviewing = ref(false);

const allDecided = computed(() => props.blocks.every((b) => b.decision));

// Every write in a batch is FAC's own R2 write (findApprovalBatch): this site, checked before approving.
const site = siteApp();
const risk = reviewRisk();
// Each write as a compact row: its title and the verb its own card would show.
const rows = computed(() =>
	props.blocks.map((block) => {
		const frame = frameFor(block);
		return { block, title: frame.title, verb: frame.primaryVerb, destructive: frame.destructive };
	}),
);
// One delete among the writes makes the batch's primary the red one, as a single card's would be.
const destructive = computed(() => rows.value.some((row) => row.destructive));

const RESPONSE = { approve: "approve", reject: "rejected" };

// Each block goes through the ordinary per-card decision, so the store still sends one resume.
const claimDecision = useDecisionClaim();
function decideAll(choice) {
	if (!claimDecision()) return;
	for (const block of props.blocks) {
		if (block.decision) continue;
		const responses = (block.interrupts || []).map((i) => ({ interruptId: i.id, response: RESPONSE[choice] }));
		emit(choice, block.id, responses);
	}
}

function decisionLabel(block) {
	return block.decision.resolution === "rejected" ? __("Rejected") : __("Approved");
}
</script>

<style scoped>
.bac-list {
	list-style: none;
	margin: 0;
	padding: 0 16px 8px;
}

.bac-item {
	display: flex;
	align-items: baseline;
	justify-content: space-between;
	gap: 10px;
	padding: 6px 0;
	font-size: 13px;
	color: var(--ql-text);
}

.bac-item + .bac-item {
	border-top: 1px solid var(--ql-border);
}

.bac-text {
	min-width: 0;
	overflow-wrap: anywhere;
}

.bac-decision {
	flex: none;
	font-size: 12px;
	font-weight: 600;
	color: var(--ql-accent);
}

.bac-verb {
	flex: none;
	font-size: 12px;
	color: var(--ql-text-secondary);
}

.bac-status {
	font-size: 13px;
	color: var(--ql-text-secondary);
}
</style>

<style scoped src="./decisionButtons.css"></style>
