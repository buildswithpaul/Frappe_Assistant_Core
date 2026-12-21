import { createRouter, createWebHistory } from "vue-router";
import { useWorkflowStore } from "@/stores/workflowStore";
import { useUserStore } from "@/stores/userStore";

export async function requireAdmin(to, from, next) {
	const userStore = useUserStore();
	// Wait for the store to actually know. Guards run before App.vue mounts,
	// so on a cold load `isAdmin` is still its initial false and every admin
	// route bounced to Profile — invisible while these pages were only ever
	// reached by in-app navigation, obvious on a deep link like the return
	// from checkout.
	await userStore.ensureLoaded();
	if (userStore.isAdmin) {
		next();
	} else {
		next("/settings/profile");
	}
}

// Admins open the whole Marketplace; other members only its Agents tab (AR's agent templates),
// and only when AR offers it.
async function marketplaceAccess() {
	const userStore = useUserStore();
	await userStore.ensureLoaded();
	if (userStore.isAdmin) return "all";
	// Boot loads capabilities after the router's first guards run, so a deep link asks for them.
	if (userStore.capabilities === null) await userStore.loadCapabilities();
	return userStore.marketplaceEnabled ? "agents" : "none";
}

const AGENTS_TAB = { path: "/marketplace", query: { tab: "agents" } };

export async function guardMarketplace(to) {
	const access = await marketplaceAccess();
	if (access === "all") return true;
	if (access === "none") return "/chat";
	return to.name === "marketplace" && to.query.tab === "agents" ? true : AGENTS_TAB;
}

// The template marketplace moved from the Agents page to the Marketplace's Agents tab. Home's Agents card
// still links the old way; a member to whom AR offers no templates stays on Agents.
export async function leaveTemplateMarketplace(to) {
	if (to.query.tab !== "marketplace") return true;
	return (await marketplaceAccess()) === "none" ? { path: "/agents" } : AGENTS_TAB;
}

const routes = [
	{
		path: "/",
		redirect: "/chat",
	},
	{
		path: "/chat",
		name: "chat",
		component: () => import("@/views/ChatView.vue"),
	},
	{
		path: "/chat/:sessionId",
		name: "chat-session",
		component: () => import("@/views/ChatView.vue"),
		props: true,
	},
	{
		path: "/chat/project/:projectId",
		name: "chat-project",
		component: () => import("@/views/ChatView.vue"),
		props: true,
	},
	{
		path: "/knowledge",
		name: "knowledge",
		component: () => import("@/views/KnowledgeBase.vue"),
	},
	{
		path: "/agents",
		name: "agents",
		component: () => import("@/views/WorkflowList.vue"),
		beforeEnter: leaveTemplateMarketplace,
	},
	{
		path: "/agents/:id",
		name: "agent-builder",
		component: () => import("@/views/WorkflowBuilder.vue"),
		props: true,
	},
	{ path: "/workflows", redirect: "/agents" },
	{ path: "/workflows/:id", redirect: (to) => ({ name: "agent-builder", params: { id: to.params.id } }) },
	{
		path: "/analytics",
		name: "analytics",
		component: () => import("@/views/AnalyticsView.vue"),
	},
	{
		path: "/pages",
		name: "pages",
		component: () => import("@/views/PagesView.vue"),
	},
	{
		path: "/pages/:name",
		name: "page",
		component: () => import("@/views/PagesView.vue"),
		props: true,
	},
	{
		path: "/marketplace",
		name: "marketplace",
		component: () => import("@/views/MarketplaceView.vue"),
		beforeEnter: guardMarketplace,
	},
	{
		path: "/marketplace/packs/:pack",
		name: "marketplace-pack",
		component: () => import("@/views/MarketplaceView.vue"),
		props: true,
		beforeEnter: guardMarketplace,
	},
	{
		path: "/connections",
		component: () => import("@/views/ConnectionsView.vue"),
		children: [
			{
				path: "",
				name: "connections",
				component: () => import("@/components/settings/ConnectionsSettings.vue"),
			},
			// Two segments, so no connection's name (one segment) can shadow it.
			{
				path: "flow/setup",
				name: "connections-flow",
				component: () => import("@/components/settings/FlowSettings.vue"),
				beforeEnter: requireAdmin,
			},
			{
				path: ":server",
				name: "connection",
				props: true,
				component: () => import("@/components/settings/connections/detail/ConnectionDetail.vue"),
			},
		],
	},
	{
		path: "/settings",
		component: () => import("@/views/SettingsView.vue"),
		// No hard redirect: on phones /settings is a full-screen menu (SettingsView
		// shows the menu pane with no leaf); on tablet/desktop SettingsView forwards
		// to the first leaf on mount. Deep links to a leaf (/settings/privacy) work
		// unchanged on every width.
		children: [
			{
				path: "profile",
				name: "settings-profile",
				component: () => import("@/components/settings/ProfileSettings.vue"),
			},
			{
				path: "appearance",
				name: "settings-appearance",
				component: () => import("@/components/settings/AppearanceSettings.vue"),
			},
			{
				path: "notifications",
				name: "settings-notifications",
				component: () => import("@/components/settings/NotificationSettings.vue"),
			},
			{
				path: "home",
				name: "settings-home",
				component: () => import("@/components/settings/HomeSettings.vue"),
			},
			{
				path: "tools",
				name: "settings-tools",
				component: () => import("@/components/settings/ToolsSettings.vue"),
			},
			{
				path: "privacy",
				name: "settings-privacy",
				component: () => import("@/components/settings/PrivacySettings.vue"),
			},
			{
				path: "my-tickets",
				name: "MyTickets",
				component: () => import("@/components/settings/MyTicketsSettings.vue"),
			},
			{
				path: "routing",
				name: "settings-routing",
				component: () => import("@/components/settings/RoutingSettings.vue"),
			},
			// Connections moved to its own page. AR's OAuth callback still returns here
			// (CONNECT_DEEP_LINK_PATH), so the redirect keeps the query and its connect handle.
			{ path: "connections", redirect: (to) => ({ name: "connections", query: to.query }) },
			{
				path: "connections/:server",
				redirect: (to) => ({ name: "connection", params: { server: to.params.server }, query: to.query }),
			},
			{
				path: "memory",
				name: "settings-memory",
				component: () => import("@/components/settings/MemorySettings.vue"),
			},
			{
				path: "users",
				name: "settings-users",
				component: () => import("@/components/settings/UsersSettings.vue"),
				beforeEnter: requireAdmin,
			},
			{
				path: "billing",
				name: "settings-billing",
				component: () => import("@/components/settings/BillingSettings.vue"),
				beforeEnter: requireAdmin,
			},
			// Flow's setup moved into Connections; old links and bookmarks land there.
			{ path: "flow", redirect: { name: "connections-flow" } },
			{
				path: "workspace",
				name: "settings-workspace",
				component: () => import("@/components/settings/WorkspaceSettings.vue"),
				beforeEnter: requireAdmin,
			},
			// Redirects for retired paths
			{ path: "general", redirect: "/settings/profile" },
			{ path: "preferences", redirect: "/settings/profile" },
			{ path: "account", redirect: "/settings/workspace" },
			// The pack pages became the Marketplace.
			{ path: "packs", redirect: "/marketplace" },
			{ path: "my-packs", redirect: "/marketplace" },
		],
	},
	// Legacy billing routes now land on the new settings route.
	{
		path: "/billing",
		redirect: "/settings/billing",
	},
	{
		path: "/billing/plans",
		redirect: "/settings/billing",
	},
	{
		path: "/:pathMatch(.*)*",
		redirect: "/chat",
	},
];

const router = createRouter({
	history: createWebHistory("/copilot/"),
	routes,
});

// Non-members are walled out of the whole SPA; /chat renders the access screen.
router.beforeEach((to) => {
	const userStore = useUserStore();
	if (userStore.registrationStatus === "no_role" && to.path !== "/chat") {
		return "/chat";
	}
});

// Unsaved changes guard for workflow builder
router.beforeEach((to, from) => {
	if (from.name === "agent-builder") {
		const store = useWorkflowStore();
		if (store.isDirty) {
			return window.confirm("You have unsaved changes. Leave anyway?");
		}
	}
});

export default router;
