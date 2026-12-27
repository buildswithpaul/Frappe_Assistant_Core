<template>
	<div class="app-layout">
		<!-- Navigation Sidebar -->
		<NavigationSidebar @open-settings="router.push('/settings')" />

		<!-- Main Content Area -->
		<main class="main-content">
			<!-- Top Bar -->
			<header class="top-bar">
				<div class="top-bar-content">
					<div class="top-bar-left">
						<button
							v-if="isDrawerWidth"
							@click="onHamburger()"
							class="sidebar-toggle-btn"
							aria-label="Toggle navigation"
						>
							<svg
								class="w-5 h-5"
								fill="none"
								stroke="currentColor"
								viewBox="0 0 24 24"
							>
								<path
									stroke-linecap="round"
									stroke-linejoin="round"
									stroke-width="2"
									d="M4 6h16M4 12h16M4 18h16"
								/>
							</svg>
						</button>
						<div class="page-title">Usage</div>
					</div>
					<div class="top-bar-actions" v-if="!drilling">
						<UsageViewSwitch v-if="userStore.isAdmin" :model-value="view" @update:model-value="setView" />
						<div class="period-selector" role="group" :aria-label="__('Period')">
							<button
								v-for="option in periods"
								:key="option.value"
								type="button"
								class="period-btn"
								:class="{ active: period === option.value }"
								:aria-pressed="period === option.value"
								@click="period = option.value"
							>
								{{ option.label }}
							</button>
						</div>
					</div>
				</div>
			</header>

			<!-- Members reach this route too; resolveUsageView never gives them the workspace view. -->
			<div class="analytics-content">
				<WorkspaceUsage v-if="view === 'workspace'" :period="period" @drilling="drilling = $event" />
				<MyUsage v-else :period="period" />
			</div>
		</main>
	</div>
</template>

<script setup>
import { computed, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import NavigationSidebar from "@/components/layout/NavigationSidebar.vue";
import WorkspaceUsage from "@/components/analytics/usage/WorkspaceUsage.vue";
import MyUsage from "@/components/analytics/usage/MyUsage.vue";
import UsageViewSwitch from "@/components/analytics/usage/UsageViewSwitch.vue";
import { resolveUsageView } from "@/components/analytics/usage/usageView";
import { useUserStore } from "@/stores/userStore";
import { useNavToggle } from "@/composables/useNavToggle";
import { __ } from "@/utils/i18n";

const route = useRoute();
const router = useRouter();
const userStore = useUserStore();
const { isDrawerWidth, onHamburger } = useNavToggle();

const periods = [
	{ value: "cycle", label: __("This cycle") },
	{ value: "previous", label: __("Previous month") },
];
const period = ref("cycle");
const drilling = ref(false);

const view = computed(() => resolveUsageView(userStore.isAdmin, route.query));

function setView(next) {
	// A purchase link belongs to the workspace view; carrying it across would open the modal there.
	const { buy, ...rest } = route.query;
	router.replace({ query: { ...rest, view: next === "me" ? "me" : undefined } });
}

// The drill-down only exists in the workspace view; leaving it must not strand the period picker.
watch(view, () => {
	drilling.value = false;
});
</script>

<style scoped>
.app-layout {
	display: flex;
	height: 100%;
	min-height: 0;
	overflow: hidden;
}

.main-content {
	flex: 1;
	display: flex;
	flex-direction: column;
	overflow: hidden;
	min-height: 0;
}

.top-bar {
	height: var(--ql-topbar-height, 56px);
	border-bottom: 1px solid var(--ql-border);
	background: var(--ql-surface);
	padding: 0 1.5rem;
	display: flex;
	align-items: center;
	flex-shrink: 0;
}

.top-bar-content {
	display: flex;
	justify-content: space-between;
	align-items: center;
	width: 100%;
}

.top-bar-left {
	display: flex;
	align-items: center;
	gap: 1rem;
}

.sidebar-toggle-btn {
	flex-shrink: 0;
	padding: 0.5rem;
	color: var(--ql-text-muted);
	background: transparent;
	border: none;
	border-radius: 0.5rem;
	cursor: pointer;
	transition: all 0.15s ease;
}

.sidebar-toggle-btn:hover {
	background-color: var(--ql-subtle);
	color: var(--ql-text);
}

.page-title {
	font-size: 1.125rem;
	font-weight: 700;
	color: var(--ql-text);
}

.top-bar-actions {
	display: flex;
	gap: 0.5rem;
}

.period-selector {
	display: flex;
	background: var(--ql-bg);
	border: 1px solid var(--ql-border);
	border-radius: 0.5rem;
	overflow: hidden;
}

.period-btn {
	white-space: nowrap;
	padding: 0.375rem 0.75rem;
	font-size: 0.8rem;
	font-weight: 600;
	color: var(--ql-text-secondary);
	background: transparent;
	border: none;
	cursor: pointer;
	transition: all 0.15s ease;
}

.period-btn:hover {
	color: var(--ql-text);
	background: var(--ql-subtle);
}

.period-btn.active {
	color: white;
	background: var(--ql-accent);
}

/* Analytics Content */
.analytics-content {
	flex: 1;
	overflow-y: auto;
	padding: 1.5rem;
}

@media (max-width: 768px) {
	.analytics-content {
		padding: 1rem;
	}
}

/* The title, view switch and period picker do not fit one line of a phone. */
@media (max-width: 520px) {
	.top-bar {
		height: auto;
		min-height: var(--ql-topbar-height, 56px);
		padding: 0.5rem 1rem;
	}

	.top-bar-content,
	.top-bar-actions {
		flex-wrap: wrap;
		gap: 0.5rem;
	}
}
</style>
