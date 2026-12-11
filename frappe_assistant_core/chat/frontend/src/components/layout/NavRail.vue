<template>
	<nav class="nav-rail" :aria-label="__('Main')">
		<RailBot />

		<div class="rail-group">
			<router-link v-slot="{ href, navigate }" to="/chat" custom>
				<a
					:href="href"
					class="rail-item"
					:class="{ active: isChatRoute }"
					data-test="rail-chat"
					:aria-label="__('Chat')"
					:data-tip="__('Chat')"
					@click="onChatClick($event, navigate)"
				>
					<svg class="rail-icon" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
						<path
							stroke-linecap="round"
							stroke-linejoin="round"
							stroke-width="2"
							d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"
						/>
					</svg>
				</a>
			</router-link>

			<router-link
				v-if="workflowsEnabled"
				to="/agents"
				class="rail-item"
				:class="{ active: route.path.startsWith('/agents') }"
				data-test="rail-agents"
				:aria-label="discovery.showDot('agents') ? __('Agents (new for you)') : __('Agents')"
				:data-tip="__('Agents')"
			>
				<span v-if="discovery.showDot('agents')" class="rail-dot" data-test="rail-dot-agents"></span>
				<svg class="rail-icon" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
					<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 10V3L4 14h7v7l9-11h-7z" />
				</svg>
			</router-link>

			<router-link
				v-if="pagesStore.hasPages"
				to="/pages"
				class="rail-item"
				:class="{ active: route.path.startsWith('/pages') }"
				data-test="rail-pages"
				:aria-label="__('Pages')"
				:data-tip="__('Pages')"
			>
				<svg class="rail-icon" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
					<rect x="3" y="3" width="18" height="18" rx="2" stroke-width="2" />
					<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 9h18M9 21V9" />
				</svg>
			</router-link>

			<router-link
				v-if="memoryEnabled"
				to="/knowledge"
				class="rail-item"
				:class="{ active: route.path.startsWith('/knowledge') }"
				data-test="rail-knowledge"
				:aria-label="discovery.showDot('knowledge') ? __('Knowledge Base (new for you)') : __('Knowledge Base')"
				:data-tip="__('Knowledge Base')"
			>
				<span v-if="discovery.showDot('knowledge')" class="rail-dot" data-test="rail-dot-knowledge"></span>
				<svg class="rail-icon" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
					<path
						stroke-linecap="round"
						stroke-linejoin="round"
						stroke-width="2"
						d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253"
					/>
				</svg>
			</router-link>

			<router-link
				to="/connections"
				class="rail-item"
				:class="{ active: route.path.startsWith('/connections') }"
				data-test="rail-connections"
				:aria-label="discovery.showDot('connections') ? __('Connections (new for you)') : __('Connections')"
				:data-tip="__('Connections')"
			>
				<span v-if="discovery.showDot('connections')" class="rail-dot" data-test="rail-dot-connections"></span>
				<svg class="rail-icon" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
					<path
						stroke-linecap="round"
						stroke-linejoin="round"
						stroke-width="2"
						d="M13.828 10.172a4 4 0 010 5.656l-3 3a4 4 0 01-5.656-5.656l1.5-1.5M10.172 13.828a4 4 0 010-5.656l3-3a4 4 0 015.656 5.656l-1.5 1.5"
					/>
				</svg>
			</router-link>

			<router-link
				v-if="isAdmin || marketplaceEnabled"
				to="/marketplace"
				class="rail-item"
				:class="{ active: route.path.startsWith('/marketplace') }"
				data-test="rail-marketplace"
				:aria-label="__('Marketplace')"
				:data-tip="__('Marketplace')"
			>
				<svg class="rail-icon" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
					<path
						stroke-linecap="round"
						stroke-linejoin="round"
						stroke-width="2"
						d="M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73zM12 22V12M3.29 7 12 12l8.71-5M7.5 4.27l9 5.15"
					/>
				</svg>
			</router-link>

			<router-link
				to="/analytics"
				class="rail-item"
				:class="{ active: route.path.startsWith('/analytics') }"
				data-test="rail-usage"
				:aria-label="__('Usage')"
				:data-tip="__('Usage')"
			>
				<svg class="rail-icon" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
					<path
						stroke-linecap="round"
						stroke-linejoin="round"
						stroke-width="2"
						d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"
					/>
				</svg>
			</router-link>
		</div>

		<div class="rail-group rail-bottom">
			<button
				type="button"
				class="rail-item"
				data-test="rail-desk"
				:aria-label="__('Back to Desk')"
				:data-tip="__('Back to Desk')"
				@click="$emit('return-to-desk')"
			>
				<svg class="rail-icon" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
					<path
						stroke-linecap="round"
						stroke-linejoin="round"
						stroke-width="2"
						d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6"
					/>
				</svg>
			</button>
			<UserDropdown @open-settings="$emit('open-settings')" />
		</div>
	</nav>
</template>

<script setup>
import { computed, onMounted } from "vue";
import { storeToRefs } from "pinia";
import { useRoute } from "vue-router";
import { usePagesStore } from "@/stores/pagesStore";
import { useUserStore } from "@/stores/userStore";
import { useDiscoveryStore } from "@/stores/discoveryStore";
import { __ } from "@/utils/i18n";
import RailBot from "@/components/discover/RailBot.vue";
import UserDropdown from "./UserDropdown.vue";

const props = defineProps({
	panelCollapsed: { type: Boolean, default: false },
});

const emit = defineEmits(["return-to-desk", "open-settings", "toggle-sidebar"]);

const route = useRoute();
const { memoryEnabled, workflowsEnabled, isAdmin, marketplaceEnabled } = storeToRefs(useUserStore());
const pagesStore = usePagesStore();
// A quiet dot on features this user has never opened; it goes once they open it.
const discovery = useDiscoveryStore();

onMounted(() => pagesStore.ensureLoaded());

const isChatRoute = computed(() => route.path.startsWith("/chat") || route.path === "/");

// On a chat route with the panel collapsed, Chat only reopens the panel: navigating to
// /chat would drop the open chat or project page.
function onChatClick(event, navigate) {
	if (props.panelCollapsed && isChatRoute.value) {
		event.preventDefault();
		emit("toggle-sidebar");
		return;
	}
	navigate(event);
}
</script>

<style scoped>
.nav-rail {
	display: flex;
	flex-direction: column;
	align-items: center;
	gap: 0.75rem;
	width: var(--ql-rail-width, 52px);
	flex-shrink: 0;
	padding: 0.75rem 0;
	background-color: var(--ql-surface);
	border-right: 1px solid var(--ql-border);
	height: 100%;
	box-sizing: border-box;
}

.rail-group {
	display: flex;
	flex-direction: column;
	align-items: center;
	gap: 0.25rem;
}

.rail-bottom {
	margin-top: auto;
	gap: 0.5rem;
}

.rail-item {
	position: relative;
	display: flex;
	align-items: center;
	justify-content: center;
	width: 2.25rem;
	height: 2.25rem;
	border-radius: 0.5rem;
	color: var(--ql-text-muted);
	background: none;
	border: none;
	cursor: pointer;
	text-decoration: none;
	transition: background-color 0.15s ease, color 0.15s ease;
}

.rail-item:hover {
	background-color: var(--ql-subtle);
	color: var(--ql-text);
}

.rail-item.active {
	background-color: var(--ql-accent-soft);
	color: var(--ql-accent);
}

/* A quick label to the right of each icon, on hover and on keyboard focus. */
.rail-item[data-tip]::after {
	content: attr(data-tip);
	position: absolute;
	left: calc(100% + 10px);
	top: 50%;
	transform: translate(-4px, -50%);
	padding: 4px 8px;
	border-radius: 6px;
	background: var(--ql-text);
	color: var(--ql-surface);
	font-size: 12px;
	font-weight: 500;
	line-height: 1.3;
	white-space: nowrap;
	pointer-events: none;
	opacity: 0;
	z-index: 50;
	transition: opacity 0.12s ease, transform 0.12s ease;
}
.rail-item[data-tip]:hover::after,
.rail-item[data-tip]:focus-visible::after {
	opacity: 1;
	transform: translate(0, -50%);
	transition-delay: 0.25s;
}
@media (prefers-reduced-motion: reduce) {
	.rail-item[data-tip]::after { transition: none; transform: translate(0, -50%); }
}

.rail-icon {
	width: 1.25rem;
	height: 1.25rem;
}

.rail-dot {
	position: absolute;
	top: 5px;
	right: 5px;
	width: 8px;
	height: 8px;
	border-radius: 50%;
	background: var(--ql-gold);
	border: 1.5px solid var(--ql-surface);
	pointer-events: none;
}
.rail-dot::after {
	content: "";
	position: absolute;
	inset: -2px;
	border-radius: 50%;
	border: 2px solid var(--ql-gold);
	animation: rail-dot-ring 1.8s ease-out infinite;
}
@keyframes rail-dot-ring {
	from { transform: scale(1); opacity: 0.9; }
	to { transform: scale(2.4); opacity: 0; }
}
@media (prefers-reduced-motion: reduce) {
	.rail-dot::after { animation: none; opacity: 0; }
}
</style>
