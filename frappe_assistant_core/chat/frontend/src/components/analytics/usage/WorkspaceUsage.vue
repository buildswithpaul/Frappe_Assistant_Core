<template>
	<div class="workspace-usage">
		<!-- Buy credits must not depend on the analytics call: without a window to show, the band
		     stands in for the plan section. -->
		<template v-if="!selectedConversation">
			<UsageHero
				v-if="shownWindow"
				:window="shownWindow"
				:previous="isPrevious"
				:flow-connected="Boolean(flowState?.using_fac_cloud)"
				:credit-balance="creditBalance"
				:members-at-limit="membersAtLimit"
				@buy-credits="openCreditPurchase"
			/>
			<CreditsBand
				v-else-if="quotaInfo"
				:quota="quotaInfo"
				:members-at-limit="membersAtLimit"
				@buy-credits="openCreditPurchase"
			/>
			<p v-if="verificationMessage" class="purchase-message" role="alert">{{ verificationMessage }}</p>
		</template>

		<!-- Loading State -->
		<div v-if="loading" class="analytics-state">
			<div class="loading-spinner"></div>
			<p>{{ __("Loading usage data...") }}</p>
		</div>

		<!-- Error State -->
		<div v-else-if="error" class="analytics-state">
			<svg class="state-icon" fill="none" stroke="currentColor" viewBox="0 0 24 24">
				<path
					stroke-linecap="round"
					stroke-linejoin="round"
					stroke-width="2"
					d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
				/>
			</svg>
			<p>{{ error }}</p>
			<button class="retry-btn" @click="loadData()">{{ __("Retry") }}</button>
		</div>

		<!-- Drill-Down View -->
		<ConversationDrillDown
			v-else-if="selectedConversation"
			:conversation="selectedConversation"
			:messages="conversationMessages"
			:loading="messagesLoading"
			@back="clearDrillDown"
		/>

		<p v-else-if="!shownWindow" class="usage-notice">
			{{ __("Usage details aren't available from FAC Cloud right now") }}
		</p>

		<!-- Hidden, not removed, under the drill-down: Back returns to the view and row left. -->
		<SpendTable
			v-if="shownWindow"
			v-show="!selectedConversation"
			:window="shownWindow"
			:previous="isPrevious"
			:conversations="conversations"
			:conversations-loading="conversationsLoading"
			:conversations-failed="Boolean(conversationsError)"
			:has-more="conversationsPagination.has_more"
			:person-conversations="personConversations"
			:person-conversations-failed="personConversationsFailed"
			:flow-state="flowState"
			:flow-runs="flowRuns"
			:flow-runs-failed="flowRunsFailed"
			:members-at-limit-ids="membersAtLimitIds"
			@select-person="selectPerson"
			@select-conversation="loadMessageCredits"
			@load-more="loadMoreConversations"
			@retry-conversations="retryConversations"
		/>

		<CreditPurchaseModal
			:is-open="showCreditPurchase"
			:gateways="availableGateways"
			:is-processing="purchasingCredits"
			@close="showCreditPurchase = false"
			@purchase="handleCreditPurchase"
		/>
	</div>
</template>

<script setup>
import { computed, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { storeToRefs } from "pinia";
import { api } from "@/api/client";
import { useUserStore } from "@/stores/userStore";
import ConversationDrillDown from "@/components/analytics/ConversationDrillDown.vue";
import CreditPurchaseModal from "@/components/settings/CreditPurchaseModal.vue";
import CreditsBand from "./CreditsBand.vue";
import SpendTable from "./SpendTable.vue";
import UsageHero from "./UsageHero.vue";
import { memberIdsAtLimit, membersAtLimitLabel } from "./usageHelpers";
import { useAnalyticsData } from "@/composables/useAnalyticsData";
import { useBillingData } from "@/composables/useBillingData";
import { useFlowStatus } from "@/composables/useFlowStatus";
import { useSpenderDetails } from "@/composables/useSpenderDetails";
import { logger } from "@/utils/logger";
import { __ } from "@/utils/i18n";

const props = defineProps({
	// "cycle" or "previous": which of the breakdown's two windows the page shows.
	period: { type: String, default: "cycle" },
});

const emit = defineEmits(["drilling"]);

// AR clamps a page of members to 100, so one page gives a count or a lower bound ("3+").
const MEMBER_PAGE_SIZE = 100;

const route = useRoute();
const router = useRouter();
const userStore = useUserStore();
const { quotaInfo } = storeToRefs(userStore);
const { status: flowState, loadFlowStatus } = useFlowStatus();

const {
	openCreditPurchase,
	handleCreditPurchase,
	showCreditPurchase,
	availableGateways,
	purchasingCredits,
	verificationMessage,
} = useBillingData();

const {
	loading,
	error,
	data,
	loadData,
	conversations,
	conversationsPagination,
	conversationsLoading,
	conversationsError,
	loadConversations,
	loadMoreConversations,
	retryConversations,
	selectedConversation,
	conversationMessages,
	messagesLoading,
	loadMessageCredits,
	clearDrillDown,
} = useAnalyticsData();

const {
	personConversations,
	personConversationsFailed,
	loadPersonConversations,
	flowRuns,
	flowRunsFailed,
	loadFlowRuns,
} = useSpenderDetails();

const membersAtLimit = ref(null);
const membersAtLimitIds = ref([]);

const isPrevious = computed(() => props.period === "previous");
// Null while loading, on error and when FAC Cloud sends no breakdown.
const shownWindow = computed(() =>
	loading.value || error.value ? null : (data.value?.breakdown?.[props.period] ?? null),
);
// A fallback snapshot reports an unknown balance as 0, which the plan section would take as none.
const creditBalance = computed(() =>
	quotaInfo.value?.is_fallback ? null : (quotaInfo.value?.credit_balance ?? null),
);

// The table asks on mount, on another selection and for another window.
function selectPerson(userId) {
	loadPersonConversations(userId, shownWindow.value);
}

// The window itself, not its dates: a reload of the page asks again for the same ones.
watch(shownWindow, (shown) => {
	if (!shown) return;
	loadConversations(shown);
	loadFlowRuns(shown);
});

watch(selectedConversation, (conversation) => emit("drilling", Boolean(conversation)));

async function loadMembersAtLimit() {
	try {
		const result = await api.users.list("Active", MEMBER_PAGE_SIZE, 0);
		membersAtLimit.value = membersAtLimitLabel(result);
		membersAtLimitIds.value = memberIdsAtLimit(result?.users);
	} catch (err) {
		logger.error("Failed to load members at limit:", err);
		membersAtLimit.value = null;
		membersAtLimitIds.value = [];
	}
}

// A link such as /analytics?buy=1 opens the purchase modal. Drop the param
// first so a refresh does not reopen it.
async function openPurchaseFromLink() {
	if (!route.query.buy) return;
	await router.replace({ query: { ...route.query, buy: undefined } });
	await openCreditPurchase();
}

loadData();

onMounted(() => {
	// Boot may have seeded quotaInfo, but it can be stale; always refresh.
	userStore.loadQuota();
	// Members never reach this page, but do not spend the calls if one does.
	if (userStore.isAdmin) {
		loadMembersAtLimit();
		loadFlowStatus({ force: true });
	}
	openPurchaseFromLink();
});
</script>

<style scoped>
.usage-notice {
	margin: 0;
	padding: 2rem 1rem;
	text-align: center;
	font-size: 0.875rem;
	color: var(--ql-text-secondary);
}

/* States */
.analytics-state {
	display: flex;
	flex-direction: column;
	align-items: center;
	justify-content: center;
	padding: 4rem 2rem;
	text-align: center;
	color: var(--ql-text-secondary);
}

.analytics-state p {
	font-size: 0.875rem;
	color: var(--ql-text-muted);
}

.state-icon {
	width: 48px;
	height: 48px;
	color: var(--ql-text-muted);
	margin-bottom: 1rem;
}

.loading-spinner {
	width: 32px;
	height: 32px;
	border: 3px solid var(--ql-border);
	border-top-color: var(--ql-accent);
	border-radius: 50%;
	animation: spin 0.8s linear infinite;
	margin-bottom: 1rem;
}

@keyframes spin {
	to {
		transform: rotate(360deg);
	}
}

.retry-btn {
	margin-top: 1rem;
	padding: 0.5rem 1rem;
	font-size: 0.875rem;
	color: var(--ql-accent);
	background: transparent;
	border: 1px solid var(--ql-accent);
	border-radius: 0.375rem;
	cursor: pointer;
}

.retry-btn:hover {
	background: var(--ql-accent-soft);
}

.purchase-message {
	margin: -0.75rem 0 1.5rem;
	font-size: 0.8rem;
	color: var(--ql-danger);
}
</style>
