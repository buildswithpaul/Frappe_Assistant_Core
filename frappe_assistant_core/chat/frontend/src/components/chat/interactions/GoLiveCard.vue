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
		class="go-live-card"
		:title="title"
		:subtitle="subtitle"
		:app="site"
		:risk="risk"
		:decided="allDecided"
	>
		<ul class="glc-list">
			<li v-for="block in blocks" :key="block.id" class="glc-item" :data-interaction-id="block.id">
				<div class="glc-row">
					<span class="glc-text">{{ approvalHeadline(block) }}</span>
					<span v-if="block.decision" class="glc-decision">{{ decisionLabel(block) }}</span>
					<Button
						class="glc-toggle"
						variant="ghost"
						size="sm"
						:aria-expanded="isOpen(block.id)"
						@click="toggle(block.id)"
					>
						{{ isOpen(block.id) ? __("Hide code") : __("Show code") }}
					</Button>
				</div>
				<div v-if="isOpen(block.id)" class="glc-code">
					<ApprovalDetails :block="block" @blocking="setBlocking(block.id, $event)" />
				</div>
			</li>
		</ul>

		<template #actions-start>
			<span v-if="allDecided" class="glc-status" role="status">
				{{ submitting ? __("Submitting…") : __("Decided") }}
			</span>
			<Button v-else class="glc-review" variant="ghost" size="sm" :disabled="submitting" @click="reviewing = true">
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
				:disabled="submitting || blockingIds.size > 0"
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
import ApprovalDetails from "./ApprovalDetails.vue";
import InteractionShell from "./InteractionShell.vue";
import { frameFor, setupRisk, siteApp } from "./approvalFrame";
import { approvalHeadline } from "./approvalHeadline";
import { allGoLive } from "./goLiveBatch";
import { useDecisionClaim } from "./useDecisionClaim";

const props = defineProps({
	// Waiting switch-on approvals on one message (see findGoLiveBatch), in the order AR asked.
	blocks: { type: Array, required: true },
	submitting: { type: Boolean, default: false },
});
const emit = defineEmits(["approve", "reject"]);

// "Review each" hands every change to its own card; there is no folding back mid-decision.
const reviewing = ref(false);
const openIds = ref(new Set());
// Revealed items still loading the code they replace; approving waits on them, as one card does.
const blockingIds = ref(new Set());

const allDecided = computed(() => props.blocks.every((b) => b.decision));
// Drafts that FACO asked about with a change that goes live are not all "going live".
const live = computed(() => allGoLive(props.blocks));
const title = computed(() =>
	live.value ? __("{0} changes go live", [props.blocks.length]) : __("{0} site changes", [props.blocks.length])
);
const subtitle = computed(() =>
	live.value
		? __("Approving switches these on for the people they reach. Each one's code is one click away.")
		: __("Approving makes these changes to this site's setup. Each one's code is one click away.")
);
// One destructive change among them makes the primary the red one, as a single card's would be.
const destructive = computed(() => props.blocks.some((block) => frameFor(block).destructive));

// Switching customisation code on is a change to this site's setup.
const site = siteApp();
const risk = setupRisk();

const RESPONSE = { approve: "approve", reject: "rejected" };

function isOpen(id) {
	return openIds.value.has(id);
}

function setBlocking(id, loading) {
	const next = new Set(blockingIds.value);
	if (loading) next.add(id);
	else next.delete(id);
	blockingIds.value = next;
}

function toggle(id) {
	const next = new Set(openIds.value);
	if (!next.delete(id)) {
		next.add(id);
	} else {
		setBlocking(id, false);
	}
	openIds.value = next;
}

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
.glc-list {
	list-style: none;
	margin: 0;
	padding: 0 16px 8px;
}

.glc-item {
	padding: 6px 0;
	font-size: 13px;
	color: var(--ql-text);
}

.glc-item + .glc-item {
	border-top: 1px solid var(--ql-border);
}

.glc-row {
	display: flex;
	align-items: baseline;
	gap: 10px;
}

.glc-text {
	flex: 1;
	min-width: 0;
	overflow-wrap: anywhere;
}

.glc-decision {
	flex: none;
	font-size: 12px;
	font-weight: 600;
	color: var(--ql-accent);
}

.glc-code {
	margin-top: 6px;
}

.glc-status {
	font-size: 13px;
	color: var(--ql-text-secondary);
}
</style>

<style scoped src="./decisionButtons.css"></style>
