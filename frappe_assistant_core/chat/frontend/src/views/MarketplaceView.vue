<template>
	<FullPageShell>
		<div class="marketplace-view">
			<PackDetail v-if="pack" :key="pack" :class="FUI_SCOPE" :pack="pack" />
			<template v-else>
				<header :class="['marketplace-view__head', FUI_SCOPE]">
					<div class="marketplace-view__text">
						<h1 class="marketplace-view__title">{{ __("Marketplace") }}</h1>
						<p class="marketplace-view__lead">{{ lead }}</p>
					</div>
					<TabButtons
						v-if="tabs.length > 1"
						:model-value="tab"
						:options="tabs"
						:aria-label="__('Marketplace view')"
						data-test="marketplace-tabs"
						@update:model-value="setTab"
					/>
				</header>
				<WorkflowMarketplace v-if="tab === 'workflows'" @workflow-created="openWorkflow" />
				<PacksTab v-else :class="FUI_SCOPE" @open="openPack" />
			</template>
		</div>
	</FullPageShell>
</template>

<script setup>
// frappe-ui renders the packs, their dialogs and the tabs; the workflow marketplace keeps its own
// styles, so it sits outside the scope.
import "@/styles/fui.js";
import { computed } from "vue";
import { useRoute, useRouter } from "vue-router";
import { storeToRefs } from "pinia";
import { TabButtons } from "frappe-ui";
import { useUserStore } from "@/stores/userStore";
import { FUI_SCOPE } from "@/constants/frappeUiScope";
import { __ } from "@/utils/i18n";
import FullPageShell from "@/components/layout/FullPageShell.vue";
import PackDetail from "@/components/marketplace/PackDetail.vue";
import PacksTab from "@/components/marketplace/PacksTab.vue";
import WorkflowMarketplace from "@/components/workflows/MarketplaceView.vue";

defineProps({
	// Set on /marketplace/packs/:pack.
	pack: { type: String, default: "" },
});

const route = useRoute();
const router = useRouter();
const { isAdmin, marketplaceEnabled } = storeToRefs(useUserStore());

// Packs are for admins; the router sends anyone else here only when Workflows is offered.
const tabs = computed(() => [
	...(isAdmin.value ? [{ label: __("Packs"), value: "packs" }] : []),
	...(marketplaceEnabled.value ? [{ label: __("Workflows"), value: "workflows" }] : []),
]);
const tab = computed(() => {
	if (!isAdmin.value) return "workflows";
	return route.query.tab === "workflows" && marketplaceEnabled.value ? "workflows" : "packs";
});
const lead = computed(() =>
	isAdmin.value
		? __("Packs of skills, prompts and pages from the repos you trust.")
		: __("Ready-made agents you can start from.")
);

const setTab = (value) => router.replace({ query: value === "packs" ? {} : { tab: value } });
const openPack = (name) => router.push({ name: "marketplace-pack", params: { pack: name } });
const openWorkflow = (name) => name && router.push({ name: "agent-builder", params: { id: name } });
</script>

<style scoped>
/* The same frame as Connections: the page's full width, its padding, a serif title. */
.marketplace-view {
	display: flex;
	flex-direction: column;
	gap: var(--ql-space-6);
	width: 100%;
	padding: var(--ql-space-6);
}

.marketplace-view__head {
	display: flex;
	flex-direction: column;
	align-items: flex-start;
	gap: 22px;
}

.marketplace-view__title {
	margin: 0;
	font-family: var(--ql-font-display, Georgia, "Source Serif 4", serif);
	font-size: 28px;
	font-weight: 600;
	line-height: 1.15;
	letter-spacing: -0.01em;
	color: var(--ql-text);
}

.marketplace-view__lead {
	margin: 4px 0 0;
	font-size: 14px;
	line-height: 1.45;
	color: var(--ql-text-secondary);
}

@media (max-width: 640px) {
	.marketplace-view {
		padding: var(--ql-space-4);
	}
}
</style>
