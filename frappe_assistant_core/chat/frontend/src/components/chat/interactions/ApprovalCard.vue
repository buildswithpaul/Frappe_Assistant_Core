<template>
	<InteractionShell
		class="approval-card"
		:class="{ 'card-decided': hasDecision }"
		:title="frame.title"
		:subtitle="frame.consequence"
		:app="frame.app"
		:risk="frame.risk"
		:destructive="frame.destructive"
		:variant="frame.kind ? 'preview' : 'ledger'"
		:decided="hasDecision"
	>
		<template v-if="message.entry.value">
			<div v-if="message.failed.value" class="approval-description">{{ __("Couldn't load the preview") }}</div>
			<div v-else-if="message.blockedReason.value !== null" class="approval-description">
				{{ message.blockedReason.value }}
			</div>
			<MessagePreview v-else :preview="message.preview.value" v-bind="message.fields.value" />
		</template>

		<!-- B: the email, event, record or change itself, with every field one click away -->
		<ApprovalPreview v-else-if="frame.kind" :block="block" :kind="frame.kind" @blocking="codeLoading = $event" />

		<template v-else>
			<div v-if="toolDescription" class="approval-description">{{ toolDescription }}</div>

			<!-- An import: its file, new or updated records, rows left out, submitting, the mapping (#34415) -->
			<ImportApprovalSummary v-if="isImport && block.input" :input="block.input" />
			<!-- An opening entry: its totals and its balancing line (#34433) -->
			<OpeningBalancesApprovalSummary v-else-if="isOpeningBalances && block.input" :input="block.input" />

			<!-- Several records in one call: each one, so the user sees what they approve -->
			<RecordTables v-if="recordCount" :input="block.input" :tool-name="block.tool_name" />

			<ApprovalDetails :block="block" @blocking="codeLoading = $event" />
		</template>

		<template #actions-start>
			<div v-if="hasDecision" class="decided-banner" role="status">
				<span class="decided-label">{{ decidedLabel }}</span>
				<span v-if="batchInfo" class="decided-batch">{{ batchInfo }}</span>
			</div>
			<template v-else>
				<!-- A B card's quiet way out: the composer, to say what to change instead -->
				<Button
					v-if="frame.kind && canGoAhead"
					class="change-in-chat"
					variant="ghost"
					size="sm"
					data-test="change-in-chat"
					@click="emit('ask-for-changes')"
				>
					{{ __("Change it in chat") }}
				</Button>
				<Checkbox
					v-if="offerTrust"
					v-model="dontAskAgain"
					class="trust-choice"
					:label="trustText"
					:disabled="submitting || message.loading.value"
				/>
			</template>
		</template>

		<template v-if="!hasDecision" #actions>
			<Button
				v-if="message.blockedReason.value !== null"
				class="ql-btn-reject"
				variant="subtle"
				:disabled="submitting"
				@click="handleReject"
			>
				{{ __("Dismiss") }}
			</Button>

			<template v-else>
				<Button
					class="ql-btn-reject"
					variant="subtle"
					:disabled="submitting"
					:loading="clicked === 'reject' && submitting"
					@click="handleReject"
				>
					{{ frame.secondaryVerb }}
				</Button>
				<Button
					v-if="!message.failed.value"
					class="ql-btn-approve"
					variant="solid"
					:class="{ 'is-destructive': frame.destructive }"
					:theme="frame.destructive ? 'red' : 'gray'"
					:disabled="submitting || message.loading.value || codeLoading"
					:loading="clicked === 'approve' && submitting"
					@click="handleApprove(dontAskAgain && trustAllowed ? 'trust' : 'approve')"
				>
					{{ approveLabel }}
				</Button>
			</template>
		</template>
	</InteractionShell>
</template>

<script setup>
import { computed, nextTick, ref } from "vue";
import { __ } from "@/utils/i18n";
import { Button, Checkbox } from "@/ui/fui";
import { baseToolName, canTrust } from "@/utils/toolNames";
import ApprovalDetails from "./ApprovalDetails.vue";
import ImportApprovalSummary from "./ImportApprovalSummary.vue";
import OpeningBalancesApprovalSummary from "./OpeningBalancesApprovalSummary.vue";
import InteractionShell from "./InteractionShell.vue";
import RecordTables from "./RecordTables.vue";
import ApprovalPreview from "./preview/ApprovalPreview.vue";
import MessagePreview from "./preview/MessagePreview.vue";
import { frameFor, trustLabelFor } from "./approvalFrame";
import { documentCount } from "./helpers";
import { useMessagePreview } from "./useMessagePreview";

const props = defineProps({
	block: { type: Object, required: true },
	submitting: { type: Boolean, default: false },
	batchInfo: { type: String, default: null },
});
// ask-for-changes: "Change it in chat" wants the composer (InteractionCard focuses it).
const emit = defineEmits(["approve", "reject", "ask-for-changes"]);

const hasDecision = computed(() => Boolean(props.block.decision));
// AR always asks about customisation and R3 writes, so they get no "don't ask again".
const trustAllowed = computed(() => canTrust(props.block));
// Ticked, the approve button also stops this tool asking again (AR Tool Trust "always").
const dontAskAgain = ref(false);
// True while the stored code a switch-on would run is loading; approving it unseen is the hole.
const codeLoading = ref(false);
// Which button sent the decision, so only that one shows it is working.
const clicked = ref(null);

// Message tools (send_email, reply_to_helpdesk_ticket) show their draft as a message.
const message = useMessagePreview(() => props.block);
// The header and the buttons' words; a message tool's server preview fills in what its call leaves out.
const frame = computed(() => frameFor(props.block, message.preview.value));

// A message that can't load or can't be sent offers only its way out: no trust, no change.
const canGoAhead = computed(() => !message.failed.value && message.blockedReason.value === null);
const offerTrust = computed(() => trustAllowed.value && canGoAhead.value);
const trustText = computed(() => trustLabelFor(props.block));
const isImport = computed(() => baseToolName(props.block.tool_name) === "start_import");
const isOpeningBalances = computed(() => baseToolName(props.block.tool_name) === "import_opening_balances");

const approveLabel = computed(() => {
	if (clicked.value === "approve" && props.submitting) return __("Approving…");
	return frame.value.primaryVerb;
});

const decidedLabel = computed(() => {
	const r = props.block.decision?.resolution;
	if (r === "approved") return __("Approved");
	if (r === "trusted") return __("Approved, won't ask again");
	if (r === "rejected") return __("Rejected");
	return __("Decided");
});

// Several records in one call (create_document / update_document `documents`).
const recordCount = computed(() => documentCount(props.block.input));

// First sentence of the full MCP tool description so the user sees *what
// this tool does* before approving. Falls back to null if unavailable.
const toolDescription = computed(() => {
	const d = props.block.toolDescription || props.block.tool_description;
	if (!d) return null;
	const cleaned = String(d).replace(/\s+/g, " ").trim();
	const firstStop = cleaned.search(/[.!?]\s/);
	if (firstStop > 0 && firstStop < 200) return cleaned.slice(0, firstStop + 1);
	return cleaned.length > 140 ? cleaned.slice(0, 140) + "…" : cleaned;
});

function respond(response) {
	return (props.block.interrupts || []).map((i) => ({ interruptId: i.id, response }));
}

// Two clicks in one tick land before the parent re-renders `submitting`; only the first decides.
let decisionSent = false;
function claimDecision() {
	if (decisionSent) return false;
	decisionSent = true;
	nextTick(() => (decisionSent = false));
	return true;
}

function handleApprove(trustLevel) {
	if (!claimDecision()) return;
	clicked.value = "approve";
	emit("approve", props.block.id, respond(trustLevel));
}

function handleReject() {
	if (!claimDecision()) return;
	clicked.value = "reject";
	emit("reject", props.block.id, respond("rejected"));
}
</script>

<style scoped>
.approval-description {
	margin: 0;
	padding: 0 16px 4px;
	font-size: 13px;
	color: var(--ql-text-secondary);
	line-height: 1.5;
}

.decided-banner {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 8px;
	font-size: 13px;
}

.decided-label {
	font-weight: 600;
	color: var(--ql-accent);
}

.decided-batch {
	color: var(--ql-text-secondary);
}

/* interactionButtons.css still styles the .ql-btn-approve/.ql-btn-reject hooks (Task 8 deletes it).
   Its border and hover colours would paint over the frappe-ui Button's own, so restate those. */
.ql-btn-approve,
.ql-btn-reject {
	border: 0;
}

.ql-btn-approve:hover:not(:disabled) {
	background: var(--surface-gray-9);
}

.ql-btn-approve.is-destructive:hover:not(:disabled) {
	background: var(--surface-red-8);
}

.ql-btn-reject:hover:not(:disabled) {
	color: var(--ink-gray-8);
	background: var(--surface-gray-3);
}

/* Narrow cards (phone, Desk widget): the stacked decision buttons fill the width. */
@container (max-width: 420px) {
	.ql-btn-approve,
	.ql-btn-reject {
		width: 100%;
	}
}
</style>
