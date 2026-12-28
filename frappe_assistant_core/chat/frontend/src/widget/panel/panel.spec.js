import { describe, it, expect, vi, beforeEach, afterEach, onTestFinished } from "vitest";
import { mount, flushPromises, enableAutoUnmount, RouterLinkStub } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { nextTick } from "vue";

const getQuotaStatus = vi.fn();
vi.mock("@/api/client", () => ({
	api: {
		chat: {
			getMessages: vi.fn().mockResolvedValue({ messages: [] }),
			getSessions: vi.fn().mockResolvedValue([]),
			send: vi.fn().mockResolvedValue({}),
			createSession: vi.fn().mockResolvedValue({ session_id: "faco_new" }),
		},
		suggestions: { get: vi.fn().mockResolvedValue({ suggestions: [] }) },
		init: { initialize: vi.fn().mockResolvedValue(null) },
		models: { getAvailable: vi.fn().mockResolvedValue({ models: [] }) },
		billing: { getQuotaStatus: (...a) => getQuotaStatus(...a) },
		users: { getMyCreditStatus: vi.fn().mockResolvedValue(null) },
		notifications: { get: vi.fn().mockResolvedValue({ notifications: [] }), dismiss: vi.fn() },
		get: vi.fn(),
	},
}));

import { api } from "@/api/client";
import WidgetPanel from "./WidgetPanel.vue";
import InputArea from "@/components/chat/InputArea.vue";
import PanelApp from "./PanelApp.vue";
import WidgetWelcome from "./WidgetWelcome.vue";
import BrowserToolConfirm from "./BrowserToolConfirm.vue";
import { createRouterShim } from "./routerShim.js";
import { computePlacement, placePanel } from "./placement.js";
import { resetConfirms, listenForConfirms } from "./confirmQueue.js";
import { bridge } from "../bridge.js";
import { useChatStore } from "@/stores/chatStore";
import { useUserStore } from "@/stores/userStore";
import { useModelStore } from "@/stores/modelStore";
import { useSpotlightStore } from "@/stores/spotlightStore";
import { useNotificationStore } from "@/stores/notificationStore";
import { configureSurface, resetSurface } from "@/stores/chat/surface";
import { configureWidgetSurface } from "./widgetSurface.js";
import { mountPanel } from "./main.js";
import { DAILY_KEY, localDate } from "@/components/spotlight/spotlightRules";

// A panel left mounted keeps its document-level listeners alive into the next test.
enableAutoUnmount(afterEach);

const stubs = { ChatInterface: true, InputArea: true, CreditMeter: true, SpotlightHost: true, NotificationHost: true };
const SendStub = { template: "<i />" };

describe("router shim", () => {
	it("opens FAC Chat for any route a shared component pushes", async () => {
		const open = vi.spyOn(window, "open").mockImplementation(() => null);
		const router = createRouterShim();
		await router.push("/settings/billing?tab=plans");
		expect(open).toHaveBeenCalledWith("/copilot/settings/billing?tab=plans", "_blank", "noopener");
		// The shim has no pages of its own: the navigation itself must be cancelled.
		expect(router.currentRoute.value.fullPath).toBe("/");
	});
});

describe("router shim named routes", () => {
	it("resolves a push by route name to FAC Chat's path (WorkflowCreatedBlock's button)", async () => {
		const open = vi.spyOn(window, "open").mockImplementation(() => null);
		await createRouterShim().push({ name: "agent-builder", params: { id: "wf-1" } });
		expect(open).toHaveBeenCalledWith("/copilot/agents/wf-1", "_blank", "noopener");
	});

	it("knows every named route FAC Chat's router has, so a rename there cannot silently break Desk", async () => {
		const real = (await import("@/router/index.js")).default;
		const shim = createRouterShim();
		for (const r of real.getRoutes().filter((r) => r.name)) {
			expect(shim.getRoutes().find((s) => s.name === r.name)?.path, String(r.name)).toBe(r.path);
		}
	});
});

describe("widget panel", () => {
	beforeEach(() => {
		setActivePinia(createPinia());
		// Production sets "ready" once the access check answers.
		useUserStore().registrationStatus = "ready";
		resetConfirms();
		localStorage.clear();
		getQuotaStatus.mockReset().mockResolvedValue(null);
		window.frappe = { set_route: vi.fn(), get_route: () => ["List", "ToDo"], session: { user: "u@x.test" } };
		bridge.state.sessionId = "faco_1";
	});

	it("routes /app links through frappe.set_route instead of reloading", async () => {
		const w = mount(WidgetPanel, {
			global: {
				stubs: {
					// Message renderers stop propagation on their own clicks; the interceptor must still see them.
					ChatInterface: { template: '<div><a href="/app/sales-invoice/INV-1" @click.stop>x</a></div>' },
					InputArea: true,
					CreditMeter: true,
				},
			},
		});
		useChatStore().messages = [{ role: "user", content: "hi", blocks: [] }];
		await flushPromises();
		await w.find('a[href="/app/sales-invoice/INV-1"]').trigger("click");
		expect(window.frappe.set_route).toHaveBeenCalledWith("sales-invoice", "INV-1");
	});

	it("routes v16 /desk links and leaves external and modified clicks alone", async () => {
		const w = mount(WidgetPanel, {
			global: {
				stubs: {
					ChatInterface: {
						template:
							'<div><a id="d" href="/desk/todo/T-1" @click.stop>d</a><a id="x" href="https://example.org/app/todo" @click.stop>x</a></div>',
					},
					InputArea: true,
					CreditMeter: true,
				},
			},
		});
		useChatStore().messages = [{ role: "user", content: "hi", blocks: [] }];
		await flushPromises();
		await w.find("#x").trigger("click");
		expect(window.frappe.set_route).not.toHaveBeenCalled();
		await w.find("#d").trigger("click", { ctrlKey: true });
		expect(window.frappe.set_route).not.toHaveBeenCalled();
		await w.find("#d").trigger("click");
		expect(window.frappe.set_route).toHaveBeenCalledWith("todo", "T-1");
	});

	it("draws the header actions as icons that keep their accessible names", () => {
		const w = mount(WidgetPanel, { global: { stubs } });
		for (const [test, name] of [
			["new-chat", "New chat"],
			["expand", "Open Full Assistant"],
			["close", "Close"],
		]) {
			const button = w.find(`[data-test="${test}"]`);
			expect(button.find("svg").exists()).toBe(true);
			expect(button.text()).toBe("");
			expect(button.attributes("title")).toBe(name);
			expect(button.attributes("aria-label")).toBe(name);
		}
	});

	// A one-click Hide left users with no visible way back; the preference stays in My Preferences.
	it("offers no way to hide the widget from its header", () => {
		const w = mount(WidgetPanel, { global: { stubs } });
		expect(w.findAll(".wp-actions button").map((b) => b.attributes("data-test"))).toEqual([
			"new-chat",
			"expand",
			"close",
		]);
	});

	it("asks the launcher to close, and hands the session to FAC Chat on expand", async () => {
		const emit = vi.spyOn(bridge, "emit");
		const assign = vi.fn();
		const original = Object.getOwnPropertyDescriptor(window, "location");
		Object.defineProperty(window, "location", { value: { assign }, configurable: true });
		onTestFinished(() => Object.defineProperty(window, "location", original));
		const w = mount(WidgetPanel, { global: { stubs } });
		await w.find('[data-test="close"]').trigger("click");
		expect(emit).toHaveBeenCalledWith("close");
		await w.find('[data-test="expand"]').trigger("click");
		expect(JSON.parse(sessionStorage.getItem("faco_active_session")).id).toBe("faco_1");
		expect(assign).toHaveBeenCalledWith("/copilot");
	});

	describe("new chat", () => {
		const newChatButton = (w) => w.find('[data-test="new-chat"]');

		it("is disabled while the chat is empty, since it would start the chat already on screen", () => {
			const w = mount(WidgetPanel, { global: { stubs } });
			expect(newChatButton(w).attributes("disabled")).toBeDefined();
		});

		it("is disabled while a reply streams or an approved card resumes", async () => {
			const chatStore = useChatStore();
			chatStore.messages = [{ role: "user", content: "hi", blocks: [] }];
			const w = mount(WidgetPanel, { global: { stubs } });
			expect(newChatButton(w).attributes("disabled")).toBeUndefined();
			chatStore.isStreaming = true;
			await nextTick();
			expect(newChatButton(w).attributes("disabled")).toBeDefined();
			chatStore.isStreaming = false;
			chatStore.isSubmittingInterrupts = true;
			await nextTick();
			expect(newChatButton(w).attributes("disabled")).toBeDefined();
		});

		it("starts a server session, shows the welcome, and offers the chat just left", async () => {
			const chatStore = useChatStore();
			chatStore.currentSessionId = "faco_1";
			chatStore.messages = [{ role: "user", content: "hi", blocks: [] }];
			// The list the welcome loaded before faco_1 existed; the server now has faco_1 in it.
			chatStore.sessions = [{ session_id: "faco_old", preview: "Older chat" }];
			api.chat.getSessions.mockResolvedValueOnce([
				{ session_id: "faco_1", preview: "Chat just left" },
				{ session_id: "faco_old", preview: "Older chat" },
			]);
			const w = mount(WidgetPanel, { global: { stubs } });
			await newChatButton(w).trigger("click");
			await flushPromises();
			expect(api.chat.createSession).toHaveBeenCalled();
			expect(chatStore.currentSessionId).toBe("faco_new");
			expect(w.find(".ww").exists()).toBe(true);
			expect(w.text()).toContain("Chat just left");
		});

		it("keeps the conversation when the server refuses a new session", async () => {
			api.chat.createSession.mockRejectedValueOnce(new Error("offline"));
			const chatStore = useChatStore();
			chatStore.currentSessionId = "faco_1";
			chatStore.messages = [{ role: "user", content: "hi", blocks: [] }];
			const w = mount(WidgetPanel, { global: { stubs } });
			await newChatButton(w).trigger("click");
			await flushPromises();
			expect(chatStore.currentSessionId).toBe("faco_1");
			expect(chatStore.messages).toHaveLength(1);
		});
	});

	it("hands the chat the helpers' live labels", async () => {
		const w = mount(WidgetPanel, { global: { stubs } });
		const chatStore = useChatStore();
		// The stream handlers build this shape: a streaming assistant message, and task_activity
		// fills taskActivity by task id.
		chatStore.messages = [{ role: "assistant", isStreaming: true, blocks: [] }];
		chatStore.handleTaskActivity({ task_id: "a", label: "Reading Sales Invoice list…" });
		await nextTick();
		expect(w.getComponent({ name: "ChatInterface" }).props("taskActivity")).toEqual({
			a: "Reading Sales Invoice list…",
		});
	});

	it("shows the latest turn's plan above the composer, with its helpers' live labels", async () => {
		const w = mount(WidgetPanel, { global: { stubs } });
		expect(w.find(".wps").exists()).toBe(false);
		const chatStore = useChatStore();
		// The stream handlers build this shape: plan_created adds the block to the streaming
		// assistant message, and task_activity fills taskActivity by task id.
		chatStore.messages = [
			{ role: "user", content: "compare A and B", blocks: [] },
			{
				role: "assistant",
				isStreaming: true,
				blocks: [
					{
						type: "plan",
						status: "running",
						tasks: [
							{ id: "a", title: "Customer A", status: "running", helper: true },
							{ id: "b", title: "Customer B", status: "running", helper: true },
						],
					},
				],
			},
		];
		chatStore.handleTaskActivity({ task_id: "a", label: "Reading Sales Invoice list…" });
		await nextTick();
		expect(w.find(".wps-status").text()).toBe("⠿ Running 2 in parallel · 0 of 2 done");
		expect(w.find(".wps-activity").text()).toBe("— Reading Sales Invoice list…");
	});

	it("presents a stopped turn's plan as stopped", async () => {
		const w = mount(WidgetPanel, { global: { stubs } });
		const chatStore = useChatStore();
		// get_session_history returns the row's `aborted` flag as 1; Stop's optimistic path
		// (abortStream) sets it to true on the live message. The plan keeps the statuses AR
		// last streamed before the stream closed.
		chatStore.messages = [
			{ role: "user", content: "compare A and B", blocks: [] },
			{
				role: "assistant",
				aborted: 1,
				blocks: [
					{
						type: "plan",
						status: "running",
						tasks: [
							{ id: "a", title: "Customer A", status: "running", helper: true },
							{ id: "b", title: "Customer B", status: "pending" },
						],
					},
				],
			},
		];
		await nextTick();
		expect(w.find(".wps-heading").text()).toBe("⊘ Stopped after 0 of 2 steps");
	});

	describe("plan strip on a turn waiting on the user", () => {
		const plan = {
			type: "plan",
			status: "running",
			tasks: [{ id: "a", title: "Create the quotation", status: "running" }],
		};
		const turn = (extra, blocks) => [
			{ role: "user", content: "create it", blocks: [] },
			{ role: "assistant", ...extra, blocks: [plan, ...blocks] },
		];

		it("says it is waiting for the approval, not a completed tally", async () => {
			const w = mount(WidgetPanel, { global: { stubs } });
			// handleApprovalRequired adds the pending card; the paused message is not streaming.
			useChatStore().messages = turn({}, [{ type: "interaction", id: "tu-1", interactionType: "approval", status: "pending" }]);
			await nextTick();
			expect(w.find(".wps-heading").text()).toBe("Waiting for your approval…");
		});

		it("says it is waiting for an answer on a question card", async () => {
			const w = mount(WidgetPanel, { global: { stubs } });
			useChatStore().messages = turn({}, [{ type: "interaction", id: "tu-1", interactionType: "question", status: "pending" }]);
			await nextTick();
			expect(w.find(".wps-heading").text()).toBe("Waiting for your answer…");
		});

		it("does not present an aborted turn still holding its card as stopped", async () => {
			const w = mount(WidgetPanel, { global: { stubs } });
			// handleStreamAborted keeps the local blocks when the stream_aborted event carries no
			// snapshot, so an aborted message can still hold the pending card it was paused on.
			useChatStore().messages = turn({ aborted: true }, [
				{ type: "interaction", id: "tu-1", interactionType: "approval", status: "pending" },
			]);
			await nextTick();
			expect(w.find(".wps-heading").text()).toBe("Waiting for your approval…");
		});

		it("says it is resuming while the approved card's resume is in flight", async () => {
			const w = mount(WidgetPanel, { global: { stubs } });
			const chatStore = useChatStore();
			// applyInteractionDecisions flips the card to approved before the resume stream starts;
			// isSubmittingInterrupts spans that round trip.
			chatStore.messages = turn({}, [{ type: "interaction", id: "tu-1", interactionType: "approval", status: "approved" }]);
			chatStore.isSubmittingInterrupts = true;
			await nextTick();
			expect(w.find(".wps-heading").text()).toBe("Resuming…");
		});
	});

	describe("plan strip across turns", () => {
		// A conversation keeps every turn's blocks; a hydrated turn carries no isStreaming flag.
		const olderTurn = {
			role: "assistant",
			blocks: [
				{
					type: "plan",
					status: "done",
					tasks: [
						{ id: "1", title: "Old step one", status: "done" },
						{ id: "2", title: "Old step two", status: "done" },
					],
				},
			],
		};

		it("hides the strip when the latest turn has no plan, even if an older one did", async () => {
			const w = mount(WidgetPanel, { global: { stubs } });
			useChatStore().messages = [
				{ role: "user", content: "plan it", blocks: [] },
				olderTurn,
				{ role: "user", content: "thanks", blocks: [] },
				{ role: "assistant", content: "You're welcome.", blocks: [{ type: "text", id: "t", content: "You're welcome." }] },
			];
			await nextTick();
			expect(w.find(".wps").exists()).toBe(false);
		});

		it("follows the newer turn's plan live, then reads its tally when that turn ends", async () => {
			const w = mount(WidgetPanel, { global: { stubs } });
			const chatStore = useChatStore();
			const newer = {
				role: "assistant",
				isStreaming: true,
				blocks: [
					{
						type: "plan",
						status: "running",
						tasks: [
							{ id: "a", title: "New step", status: "running" },
							{ id: "b", title: "Next step", status: "pending" },
							{ id: "c", title: "Last step", status: "pending" },
						],
					},
				],
			};
			chatStore.messages = [
				{ role: "user", content: "plan it", blocks: [] },
				olderTurn,
				{ role: "user", content: "now the next one", blocks: [] },
				newer,
			];
			await nextTick();
			expect(w.find(".wps-status").text()).toBe("⠿ Working through 3 steps · 0 of 3 done");
			// The newer turn's running row, not the older turn's.
			expect(w.find(".wps-activity").text()).toBe("— New step");

			// stream_complete flips the message's isStreaming off and closes the first task.
			chatStore.messages[3].isStreaming = false;
			chatStore.messages[3].blocks[0].tasks[0].status = "done";
			await nextTick();
			const toggle = w.find(".wps-heading");
			expect(toggle.text()).toBe("✓ Completed 1 of 3 steps");
			expect(toggle.attributes("aria-expanded")).toBe("false");
			expect(w.find(".task-row").exists()).toBe(false);
		});
	});

	it("shows the welcome until there is a conversation", async () => {
		const w = mount(WidgetPanel, { global: { stubs } });
		expect(w.find(".ww").exists()).toBe(true);
		useChatStore().messages = [{ role: "user", content: "hi", blocks: [] }];
		await nextTick();
		expect(w.find(".ww").exists()).toBe(false);
	});

	it("names the form in the composer placeholder, once Desk has loaded each record", async () => {
		let route = ["Form", "Sales Invoice", "SINV-0001"];
		let formsByDoctype = { "Sales Invoice": { frm: { doctype: "Sales Invoice", doc: { name: "SINV-0001" }, is_new: () => false } } };
		let onChange;
		let onRefresh;
		window.jQuery = () => ({ on: (_e, fn) => (onRefresh = fn), off: vi.fn() });
		window.frappe = {
			get_route: () => route,
			router: { on: (_e, fn) => (onChange = fn), off: vi.fn() },
			views: { get formview() { return formsByDoctype; } },
		};
		const settle = () => new Promise((resolve) => setTimeout(resolve, 80));
		const w = mount(WidgetPanel, { global: { stubs } });
		await nextTick();
		expect(w.findComponent(InputArea).props("placeholder")).toBe("Ask about this Sales Invoice…");
		// Router change fires before the Customer doc exists: the route already names the doctype.
		route = ["Form", "Customer", "CUST-0001"];
		formsByDoctype = {};
		onChange();
		await settle();
		expect(w.findComponent(InputArea).props("placeholder")).toBe("Ask about this Customer…");
		formsByDoctype = { Customer: { frm: { doctype: "Customer", doc: { name: "CUST-0001" }, is_new: () => false } } };
		onRefresh();
		await settle();
		expect(w.findComponent(InputArea).props("placeholder")).toBe("Ask about this Customer…");
		delete window.frappe;
		delete window.jQuery;
	});

	it("sends a suggestion picked on the welcome", async () => {
		const chatStore = useChatStore();
		chatStore.sendMessage = vi.fn().mockResolvedValue();
		const w = mount(WidgetPanel, { global: { stubs } });
		w.findComponent(WidgetWelcome).vm.$emit("suggestion", "Show me my pending tasks");
		await flushPromises();
		expect(chatStore.sendMessage).toHaveBeenCalledWith("Show me my pending tasks", [], null, null, null, {
			skipQueue: false,
		});
	});

	it("sends the page the user is on when the widget runs outside Desk", async () => {
		const { setHost } = await import("../host/index.js");
		const { deskHost } = await import("../host/deskHost.js");
		setHost({ ...deskHost, sendContext: () => ({ type: "app_page", path: "/helpdesk/tickets/7" }) });
		onTestFinished(() => setHost(null));
		const chatStore = useChatStore();
		chatStore.sendMessage = vi.fn().mockResolvedValue();
		const w = mount(WidgetPanel, { global: { stubs } });
		w.findComponent(WidgetWelcome).vm.$emit("suggestion", "What is this ticket about?");
		await flushPromises();
		expect(chatStore.sendMessage).toHaveBeenCalledWith(
			"What is this ticket about?",
			[],
			JSON.stringify({ type: "app_page", path: "/helpdesk/tickets/7" }),
			null,
			null,
			{ skipQueue: false }
		);
	});

	it("Continue after the turn credit limit sends with the model and the page a typed message would", async () => {
		const { setHost } = await import("../host/index.js");
		const { deskHost } = await import("../host/deskHost.js");
		setHost({ ...deskHost, sendContext: () => ({ type: "form", doctype: "Customer", name: "C-1" }) });
		onTestFinished(() => setHost(null));
		const chatStore = useChatStore();
		chatStore.sendMessage = vi.fn().mockResolvedValue();
		// A turn AR stopped at its credit budget (turn_budget_reached) is the bubble offering Continue.
		chatStore.messages = [{ role: "assistant", content: "Part one", blocks: [], budgetReached: true }];
		useModelStore().selectedModel = "claude-sonnet-4-6";
		const w = mount(WidgetPanel, { global: { stubs } });
		w.findComponent({ name: "ChatInterface" }).vm.$emit("continue-turn");
		await flushPromises();
		expect(chatStore.sendMessage).toHaveBeenCalledWith(
			"Continue",
			[],
			JSON.stringify({ type: "form", doctype: "Customer", name: "C-1" }),
			"claude-sonnet-4-6",
			null,
			{ skipQueue: false }
		);
	});

	it("opens a continued conversation in the widget, with any pending approval", async () => {
		const chatStore = useChatStore();
		chatStore.loadMessages = vi.fn().mockResolvedValue();
		chatStore.hydratePendingInterrupt = vi.fn();
		const w = mount(WidgetPanel, { global: { stubs } });
		w.findComponent(WidgetWelcome).vm.$emit("open-session", "faco_old");
		await flushPromises();
		expect(chatStore.loadMessages).toHaveBeenCalledWith("faco_old");
		expect(chatStore.hydratePendingInterrupt).toHaveBeenCalledWith("faco_old");
	});

	it("puts a browser-tool confirmation in the message list and resolves the launcher's promise", async () => {
		// PanelApp starts this listener for the whole life of the panel.
		onTestFinished(listenForConfirms());
		const w = mount(WidgetPanel, { global: { stubs } });
		const resolve = vi.fn();
		bridge.emit("confirm", {
			request: { tool_name: "take_screenshot", params: {}, description: "x" },
			resolve,
		});
		await nextTick();
		expect(w.text()).toContain("Capture screenshot");
		await w.find('[data-test="confirm-trust"]').trigger("click");
		expect(resolve).toHaveBeenCalledWith("trust");
		expect(w.text()).not.toContain("Capture screenshot");
	});

	it("keeps a confirmation that arrives before the panel is ready", async () => {
		// The launcher asks right after open(), while PanelApp is still initialising and the chat
		// is not mounted yet.
		const app = mount(PanelApp, { global: { stubs: { WidgetPanel: true, WidgetSetupGate: true, SpotlightHost: true, ToastContainer: true } } });
		onTestFinished(() => app.unmount());
		const resolve = vi.fn();
		bridge.emit("confirm", { request: { tool_name: "get_form_data", params: {}, description: "" }, resolve });
		const w = mount(WidgetPanel, { global: { stubs } });
		await nextTick();
		expect(w.text()).toContain("Read form data");
	});

	it("refuses an admin's send when credits are exhausted and raises the quota Spotlight", async () => {
		const chat = useChatStore();
		const send = vi.spyOn(chat, "sendMessage").mockResolvedValue();
		const spot = vi.spyOn(useSpotlightStore(), "onQuotaExhausted").mockResolvedValue();
		useUserStore().quotaInfo = { credits_exhausted: true, is_admin: true };
		const w = mount(WidgetPanel, { global: { stubs: { ...stubs, InputArea: SendStub } } });
		await w.findComponent(SendStub).vm.$emit("send", { message: "hello" });
		expect(spot).toHaveBeenCalled();
		expect(send).not.toHaveBeenCalled();
	});

	it("still sends a member's message when credits are exhausted, so they see the server's error", async () => {
		// The Spotlight is admin-only; refusing here would swallow the text with nothing shown.
		const chat = useChatStore();
		const send = vi.spyOn(chat, "sendMessage").mockResolvedValue();
		const spot = vi.spyOn(useSpotlightStore(), "onQuotaExhausted").mockResolvedValue();
		useUserStore().quotaInfo = { credits_exhausted: true, is_admin: false };
		const w = mount(WidgetPanel, { global: { stubs: { ...stubs, InputArea: SendStub } } });
		await w.findComponent(SendStub).vm.$emit("send", { message: "hello" });
		await flushPromises();
		expect(send).toHaveBeenCalled();
		expect(spot).not.toHaveBeenCalled();
	});

	describe("at the user's personal limit", () => {
		const atLimit = { has_individual_limit: true, monthly_credit_limit: 10000, credits_used_this_month: 11234 };
		const withLink = { ...stubs, InputArea: SendStub, RouterLink: RouterLinkStub };

		it("holds the send and shows what lifts it, instead of the quota Spotlight", async () => {
			api.users.getMyCreditStatus.mockResolvedValueOnce(atLimit);
			const chat = useChatStore();
			const send = vi.spyOn(chat, "sendMessage").mockResolvedValue();
			const spot = vi.spyOn(useSpotlightStore(), "onQuotaExhausted").mockResolvedValue();
			// The team is out too: buying credits would still leave this admin blocked.
			useUserStore().quotaInfo = { credits_exhausted: true, is_admin: true };
			const w = mount(WidgetPanel, { global: { stubs: withLink } });
			await flushPromises();
			await w.findComponent(SendStub).vm.$emit("send", { message: "hello" });
			await flushPromises();
			expect(send).not.toHaveBeenCalled();
			expect(spot).not.toHaveBeenCalled();
			const banner = w.find('[data-test="personal-limit-banner"]');
			expect(banner.exists()).toBe(true);
			expect(banner.text()).toContain("Settings → Users");
			expect(w.findComponent(RouterLinkStub).props("to")).toEqual({ name: "settings-users" });
			expect(w.findComponent(SendStub).attributes("hold-send")).toBe("true");
		});

		it("tells a member to ask their admin", async () => {
			api.users.getMyCreditStatus.mockResolvedValueOnce(atLimit);
			useUserStore().quotaInfo = { credits_exhausted: false, is_admin: false };
			const w = mount(WidgetPanel, { global: { stubs: withLink } });
			await flushPromises();
			expect(w.find('[data-test="personal-limit-banner"]').text()).toContain("Ask your team admin");
			expect(w.findAllComponents(RouterLinkStub)).toHaveLength(0);
		});

		it("marks the banner's figure as possibly out of date when the backend served a stale one", async () => {
			// The backend serves its last good copy, marked stale, while FAC Cloud is slow.
			api.users.getMyCreditStatus.mockResolvedValueOnce({ ...atLimit, stale: true });
			useUserStore().quotaInfo = { credits_exhausted: false, is_admin: false };
			const w = mount(WidgetPanel, { global: { stubs: withLink } });
			await flushPromises();
			expect(w.find('[data-test="personal-limit-banner"]').text()).toContain("May be out of date");
		});

		it("sends as usual under the limit", async () => {
			api.users.getMyCreditStatus.mockResolvedValueOnce({ ...atLimit, credits_used_this_month: 10 });
			const chat = useChatStore();
			const send = vi.spyOn(chat, "sendMessage").mockResolvedValue();
			useUserStore().quotaInfo = { credits_exhausted: false, is_admin: true };
			const w = mount(WidgetPanel, { global: { stubs: withLink } });
			await flushPromises();
			expect(w.find('[data-test="personal-limit-banner"]').exists()).toBe(false);
			await w.findComponent(SendStub).vm.$emit("send", { message: "hello" });
			await flushPromises();
			expect(send).toHaveBeenCalled();
		});
	});

	it("sends through the store when credits remain", async () => {
		const chat = useChatStore();
		const send = vi.spyOn(chat, "sendMessage").mockResolvedValue();
		useUserStore().quotaInfo = { credits_exhausted: false, is_admin: true };
		const w = mount(WidgetPanel, { global: { stubs: { ...stubs, InputArea: SendStub } } });
		await w.findComponent(SendStub).vm.$emit("send", { message: "hello" });
		await flushPromises();
		expect(send).toHaveBeenCalledWith("hello", [], null, null, null, { skipQueue: false });
	});

	it("fetches the full quota once on mount, because the boot payload lacks the admission flags", async () => {
		getQuotaStatus.mockResolvedValue({ credits_exhausted: true, is_admin: true });
		const pinia = createPinia();
		mount(WidgetPanel, { global: { plugins: [pinia], stubs } });
		await flushPromises();
		expect(getQuotaStatus).toHaveBeenCalledTimes(1);
		expect(useUserStore(pinia).quotaInfo.credits_exhausted).toBe(true);
	});

	describe("overage notice", () => {
		const overage = { is_admin: true, in_overage: true, credits_exhausted: false, credit_balance: 1500, billing_cycle_start: "2026-10-01" };

		it("shows once per cycle to an admin on prepaid credits, and stays dismissed", async () => {
			getQuotaStatus.mockResolvedValue(overage);
			const w = mount(WidgetPanel, { global: { stubs } });
			await flushPromises();
			expect(w.text()).toContain("Your monthly credits are used up — FAC Chat is now drawing on your prepaid credits (1.5K left).");
			await w.find('[data-test="overage-dismiss"]').trigger("click");
			expect(w.find('[data-test="overage"]').exists()).toBe(false);

			const again = mount(WidgetPanel, { global: { stubs } });
			await flushPromises();
			expect(again.find('[data-test="overage"]').exists()).toBe(false);
		});

		it("is not shown to a member", async () => {
			getQuotaStatus.mockResolvedValue({ ...overage, is_admin: false });
			const w = mount(WidgetPanel, { global: { stubs } });
			await flushPromises();
			expect(w.find('[data-test="overage"]').exists()).toBe(false);
		});
	});

	describe("mic requested by the launcher's Ctrl+Shift+Space", () => {
		const Input = { template: '<div><button class="mic-btn" /></div>' };
		const mountWith = () => mount(WidgetPanel, { attachTo: document.body, global: { stubs: { ...stubs, InputArea: Input } } });
		afterEach(() => (bridge.state.micRequested = false));

		// Production: the launcher sets the flag on a fresh Desk page, opens the panel, and the chat
		// mounts only after bootstrap, so the flag is already there when WidgetPanel mounts.
		it("clicks the mic once on mount and clears the request", () => {
			bridge.state.micRequested = true;
			const click = vi.spyOn(HTMLElement.prototype, "click");
			mountWith();
			expect(click).toHaveBeenCalledTimes(1);
			expect(click.mock.instances[0].className).toBe("mic-btn");
			expect(bridge.state.micRequested).toBe(false);
		});

		it("does nothing on mount when no mic was requested", () => {
			const click = vi.spyOn(HTMLElement.prototype, "click");
			mountWith();
			expect(click).not.toHaveBeenCalled();
		});

		it("clicks the mic for a later request while mounted, once the open has landed", () => {
			vi.useFakeTimers();
			const click = vi.spyOn(HTMLElement.prototype, "click");
			mountWith();
			bridge.state.micRequested = true;
			bridge.emit("mic");
			expect(click).not.toHaveBeenCalled();
			vi.runAllTimers();
			expect(click).toHaveBeenCalledTimes(1);
			expect(click.mock.instances[0].className).toBe("mic-btn");
			expect(bridge.state.micRequested).toBe(false);
			vi.useRealTimers();
		});

		it("stops listening once the panel is gone", () => {
			vi.useFakeTimers();
			const click = vi.spyOn(HTMLElement.prototype, "click");
			mountWith().unmount();
			bridge.emit("mic");
			vi.runAllTimers();
			expect(click).not.toHaveBeenCalled();
			vi.useRealTimers();
		});
	});
});

describe("browser tool confirmation card", () => {
	it("uses the shipped copy and emits exactly approve, trust or deny", async () => {
		const w = mount(BrowserToolConfirm, { props: { request: { tool_name: "capture_diagnostics", params: {}, description: "" } } });
		expect(w.text()).toContain("Collect page diagnostics");
		await w.find('[data-test="confirm-deny"]').trigger("click");
		await w.find('[data-test="confirm-approve"]').trigger("click");
		await w.find('[data-test="confirm-trust"]').trigger("click");
		expect(w.emitted("decide").map((e) => e[0])).toEqual(["deny", "approve", "trust"]);
	});

	it("offers allowing the tool on this page in this chat, translated through Desk's __()", async () => {
		window.__ = vi.fn((s) => `[tr] ${s}`);
		onTestFinished(() => delete window.__);
		const w = mount(BrowserToolConfirm, { props: { request: { tool_name: "take_screenshot", params: {}, description: "" } } });
		const button = w.find('[data-test="confirm-trust-page"]');
		expect(button.text()).toBe("[tr] Allow on this page in this chat");
		await button.trigger("click");
		expect(w.emitted("decide").map((e) => e[0])).toEqual(["trust_page"]);
	});

	it("offers no Always Allow to a host whose trust stays on one page in one chat", () => {
		const request = { tool_name: "take_screenshot", params: {}, description: "", alwaysAllow: false };
		const w = mount(BrowserToolConfirm, { props: { request } });
		expect(w.find('[data-test="confirm-trust"]').exists()).toBe(false);
		expect(w.find('[data-test="confirm-trust-page"]').exists()).toBe(true);
	});

	it("falls back to a generic line for an unknown tool, escaping nothing by hand", () => {
		const w = mount(BrowserToolConfirm, { props: { request: { tool_name: "<b>x</b>", params: {}, description: "" } } });
		expect(w.find("b").exists()).toBe(false);
		expect(w.text()).toContain("Run browser tool");
	});
});

describe("panel bootstrap", () => {
	const ready = {
		access: { user: "u@x.test", is_admin: false, status: "ready", preferences: { privacy_consent_complete: true } },
		user_auth: { ready: true },
		sessions: [],
	};
	const gateless = { SpotlightHost: true, ToastContainer: true, WidgetPanel: true };

	beforeEach(() => {
		setActivePinia(createPinia());
		// Production sets "ready" once the access check answers.
		useUserStore().registrationStatus = "ready";
		localStorage.clear();
		window.frappe = { session: { user: "u@x.test" }, get_route: () => [] };
		bridge.state.sessionId = "faco_1";
		bridge.state.restored = false;
		api.init.initialize.mockResolvedValue(ready);
	});
	afterEach(() => resetSurface());

	it("routes automatically in memory and leaves FAC Chat's saved model choice alone", async () => {
		// A FAC Chat user who picked a model, then opens the widget on Desk (same localStorage).
		// A real catalogue answers: restoreAllMocks would otherwise reset getAvailable to undefined
		// and send loadModels down its error branch, which never touches the saved choice.
		api.models.getAvailable.mockResolvedValue({
			models: [{ model_id: "gpt-saved", tier: "Standard", tier_rank: 1, display_name: "GPT" }],
			default_model: "gpt-saved",
			max_tier_rank: 3,
			auto_mode: { enabled: true },
		});
		localStorage.setItem("faco_selected_model", "gpt-saved");
		mount(PanelApp, { global: { stubs: gateless } });
		await flushPromises();
		expect(useModelStore().models).toHaveLength(1);
		expect(useModelStore().currentModelId).toBe("auto");
		expect(localStorage.getItem("faco_selected_model")).toBe("gpt-saved");
	});

	it("sends no explicit model until the catalogue has loaded, so the server's saved model decides", async () => {
		// A fresh browser: no localStorage, and getAvailable has not answered when the first message is sent.
		api.models.getAvailable.mockReturnValue(new Promise(() => {}));
		mount(PanelApp, { global: { stubs: gateless } });
		await flushPromises();
		expect(useModelStore().currentModelId).toBeNull();
	});

	it("passes no model to the server on a first turn sent before the catalogue loads", async () => {
		// mountPanel configures the surface the same way, and PanelApp pins before loading models.
		configureWidgetSurface();
		api.models.getAvailable.mockReturnValue(new Promise(() => {}));
		api.chat.send.mockClear();
		const app = mount(PanelApp, { global: { stubs: { ...gateless, WidgetPanel: false, ChatInterface: true, InputArea: SendStub, CreditMeter: true, NotificationHost: true } } });
		onTestFinished(() => app.unmount());
		await flushPromises();
		await app.findComponent(SendStub).vm.$emit("send", { message: "hello" });
		await flushPromises();
		expect(api.chat.send).toHaveBeenCalled();
		expect(api.chat.send.mock.calls[0][4] ?? null).toBeNull();
	});

	it("follows the saved model once the catalogue has loaded", async () => {
		api.models.getAvailable.mockResolvedValue({
			models: [{ model_id: "gpt-saved", tier: "Standard", tier_rank: 1 }],
			selected_model: "gpt-saved",
			max_tier_rank: 3,
			auto_mode: { enabled: true },
		});
		mount(PanelApp, { global: { stubs: gateless } });
		await flushPromises();
		expect(useModelStore().currentModelId).toBe("gpt-saved");
	});

	it("routes automatically once loaded when nothing is saved", async () => {
		api.models.getAvailable.mockResolvedValue({ models: [], max_tier_rank: 3, auto_mode: { enabled: true } });
		mount(PanelApp, { global: { stubs: gateless } });
		await flushPromises();
		expect(useModelStore().currentModelId).toBe("auto");
	});

	it("does not clear FAC Chat's saved model when it has been retired", async () => {
		api.models.getAvailable.mockResolvedValue({
			models: [{ model_id: "other", tier: "Standard", tier_rank: 1 }],
			max_tier_rank: 3,
			auto_mode: { enabled: true },
		});
		localStorage.setItem("faco_selected_model", "retired-model");
		mount(PanelApp, { global: { stubs: gateless } });
		await flushPromises();
		expect(useModelStore().currentModelId).toBe("auto");
		expect(localStorage.getItem("faco_selected_model")).toBe("retired-model");
	});

	it("adopts the launcher's session and publishes it back", async () => {
		const emit = vi.spyOn(bridge, "emit");
		mount(PanelApp, { global: { stubs: gateless } });
		await flushPromises();
		expect(useChatStore().currentSessionId).toBe("faco_1");
		expect(emit).toHaveBeenCalledWith("session", "faco_1");
	});

	it("remembers a chat started from the header across a reload, and tells the launcher", async () => {
		const emit = vi.spyOn(bridge, "emit");
		const w = mount(PanelApp, {
			global: { stubs: { ...stubs, ToastContainer: true, WidgetSetupGate: true } },
		});
		await flushPromises();
		useChatStore().messages = [{ role: "user", content: "hi", blocks: [] }];
		await nextTick();
		await w.find('[data-test="new-chat"]').trigger("click");
		await flushPromises();
		expect(JSON.parse(sessionStorage.getItem("faco_widget_persistent_session")).id).toBe("faco_new");
		expect(emit).toHaveBeenCalledWith("session", "faco_new");
	});

	it("restores the saved conversation when the launcher resumed one", async () => {
		bridge.state.restored = true;
		const load = vi.spyOn(useChatStore(), "loadMessages").mockResolvedValue();
		mount(PanelApp, { global: { stubs: gateless } });
		await flushPromises();
		expect(load).toHaveBeenCalledWith("faco_1");
	});

	it("shows the setup gate, not the chat, until setup and consent are complete", async () => {
		api.init.initialize.mockResolvedValue({ ...ready, user_auth: { ready: false } });
		const w = mount(PanelApp, { global: { stubs: { ...gateless, WidgetSetupGate: { template: '<i class="gate" />' } } } });
		await flushPromises();
		expect(w.find(".gate").exists()).toBe(true);
		expect(w.findComponent(WidgetPanel).exists()).toBe(false);
	});

	describe("phone backdrop", () => {
		const openAt = async (width) => {
			window.innerWidth = width;
			window.innerHeight = 844;
			const panel = await mountPanel({ css: [] });
			onTestFinished(() => panel.destroy());
			panel.open();
			return { panel, backdrop: document.getElementById("fac-widget-backdrop") };
		};

		it("dims Desk above the sheet while the panel is open at phone width", async () => {
			const { panel, backdrop } = await openAt(390);
			expect(backdrop.hidden).toBe(false);
			panel.close();
			expect(backdrop.hidden).toBe(true);
		});

		it("asks the launcher to close when the dimmed strip is tapped", async () => {
			const { backdrop } = await openAt(390);
			const close = vi.fn();
			onTestFinished(bridge.on("close", close));
			backdrop.click();
			expect(close).toHaveBeenCalledTimes(1);
		});

		it("never dims Desk on a wider screen", async () => {
			const { backdrop } = await openAt(1280);
			expect(backdrop.hidden).toBe(true);
		});

		it("follows a rotation while open: Desk stays dimmed beside the landscape side panel", async () => {
			const { backdrop } = await openAt(390);
			window.innerWidth = 844;
			window.innerHeight = 390;
			window.dispatchEvent(new Event("resize"));
			expect(backdrop.hidden).toBe(false);
		});

		it("never dims Desk on a tablet held sideways", async () => {
			const { backdrop } = await openAt(1180);
			window.innerHeight = 820;
			window.dispatchEvent(new Event("resize"));
			expect(backdrop.hidden).toBe(true);
		});

		it("is removed with the panel", async () => {
			const { panel, backdrop } = await openAt(390);
			expect(backdrop).not.toBeNull();
			panel.destroy();
			expect(document.getElementById("fac-widget-backdrop")).toBeNull();
		});
	});

	it("gives frappe-ui's overlays a .fac-fui target inside the panel's shadow root", async () => {
		const panel = await mountPanel({ css: [] });
		onTestFinished(() => panel.destroy());
		const root = document.getElementById("fac-widget-panel").shadowRoot;
		const app = root.querySelector(".fac-panel-root").__vue_app__;
		const target = app._context.provides[Symbol.for("frappe-ui:portal-target")];
		expect(target).toBeInstanceOf(HTMLElement);
		expect(target.classList.contains("fac-fui")).toBe(true);
		expect(target.parentNode).toBe(root);
	});

	it("never mounts the full-screen Spotlight over Desk", async () => {
		// The widget shares Desk's page; a modal overlay would cover the form the user is working on.
		// Content is set directly here; production reaches it through evaluate() on a loaded
		// announcement, which the test above covers.
		mount(PanelApp, { global: { stubs: { ToastContainer: true, WidgetPanel: true } } });
		await flushPromises();
		useSpotlightStore().current = { id: "n1", kind: "announcement", title: "Agents", primary: { label: "Try" } };
		await nextTick();
		expect(document.querySelector("[data-test='spotlight-overlay']")).toBeNull();
	});

	it("keeps the widget's Spotlight daily cap under its own surface", async () => {
		configureSurface({ name: "widget", clientType: "widget", spotlightSurface: "widget" });
		const user = useUserStore();
		user.user = "u@x.test";
		user.registrationStatus = "ready";
		useNotificationStore().notifications = [
			{ id: "n1", display_style: "modal", title: "Agents", action_label: "Try", action_route: "/agents", dismissible: true },
		];
		await useSpotlightStore().evaluate();
		expect(localStorage.getItem(DAILY_KEY("u@x.test", "widget"))).toBe(localDate());
		expect(localStorage.getItem(DAILY_KEY("u@x.test", "spa"))).toBeNull();
	});
});

describe("widget Spotlight placement", () => {
	beforeEach(() => {
		setActivePinia(createPinia());
		// Production sets "ready" once the access check answers.
		useUserStore().registrationStatus = "ready";
		window.frappe = { session: { user: "u@x.test" }, get_route: () => [] };
	});

	const panelStubs = { ChatInterface: true, InputArea: true, CreditMeter: true, SpotlightHost: true };

	it("loads announcements itself, so the widget's Spotlight has something to show", async () => {
		// FAC Chat loads notifications through NotificationHost; the panel never mounted it, so the
		// widget's store stayed empty and an active announcement never reached Spotlight.
		const announcement = { id: "n1", display_style: "modal", title: "Agents", dismissible: true };
		api.notifications.get.mockResolvedValue({ user: "u@x.test", notifications: [announcement] });
		mount(WidgetPanel, { global: { stubs: panelStubs } });
		await flushPromises();
		expect(useNotificationStore().activeNotifications.map((n) => n.id)).toEqual(["n1"]);
	});

	it("stops polling announcements when the panel closes", async () => {
		const w = mount(WidgetPanel, { global: { stubs: panelStubs } });
		await flushPromises();
		const stop = vi.spyOn(useNotificationStore(), "stopPolling");
		w.unmount();
		expect(stop).toHaveBeenCalled();
	});

	it("shows high-priority and outage banners inside the panel", async () => {
		useUserStore().registrationStatus = "ready";
		api.notifications.get.mockResolvedValue({
			user: "u@x.test",
			notifications: [
				{ id: "hp", type: "info", priority: "high", display_style: "banner", title: "Planned upgrade tonight" },
				{ id: "out", type: "outage", priority: "high", title: "Assistant is degraded" },
			],
		});
		const w = mount(WidgetPanel, { global: { stubs: panelStubs } });
		await flushPromises();
		expect(w.text()).toContain("Planned upgrade tonight");
		expect(w.text()).toContain("Assistant is degraded");
	});

	it("shows a due Spotlight as a card inside the panel, not over Desk", async () => {
		// Content is set directly; production reaches it through evaluate() on a loaded announcement.
		const w = mount(WidgetPanel, { global: { stubs: { ChatInterface: true, InputArea: true, CreditMeter: true } } });
		useSpotlightStore().current = { id: "n1", kind: "announcement", title: "Agents", primary: { label: "Try" } };
		await nextTick();
		expect(w.find(".wp-messages [data-test='spotlight-card']").exists()).toBe(true);
		expect(document.querySelector("[data-test='spotlight-overlay']")).toBeNull();
	});
});

describe("placement", () => {
	const btn = (o) => ({ left: 0, right: 0, top: 0, bottom: 0, width: 56, height: 56, ...o });

	it("sits above the launcher and aligns to it on a desktop", () => {
		const css = computePlacement({ btnRect: btn({ left: 1500, right: 1556, top: 900, bottom: 956 }), width: 1600, height: 1000 });
		expect(css.bottom).toBe("110px");
		expect(css.top).toBe("auto");
		expect(css.right).toBe("44px");
		expect(css.left).toBe("auto");
	});

	it("goes below a launcher dragged to the top", () => {
		const css = computePlacement({ btnRect: btn({ left: 20, right: 76, top: 10, bottom: 66 }), width: 1600, height: 1000 });
		expect(css.top).toBe("82px");
		expect(css.bottom).toBe("auto");
		expect(css.left).toBe("20px");
	});

	it("anchors to the rect it is handed when the launcher button is hidden (0x0)", () => {
		document.body.innerHTML = "";
		const launcher = document.createElement("div");
		launcher.id = "fac-widget-launcher";
		launcher.attachShadow({ mode: "open" }).innerHTML = '<button class="faco-toggle-btn"></button>';
		document.body.appendChild(launcher);
		window.innerWidth = 1600;
		window.innerHeight = 1000;
		const host = document.createElement("div");
		const used = placePanel(host, btn({ left: 1500, right: 1556, top: 900, bottom: 956 }));
		expect(used.width).toBe(56);
		expect(host.style.bottom).toBe("110px");
		expect(host.style.right).toBe("44px");
		launcher.remove();
	});

	it("is a sheet from the bottom edge at phone width, leaving the top of Desk in view", () => {
		const css = computePlacement({ btnRect: btn({ left: 300, right: 356, top: 700, bottom: 756 }), width: 390, height: 844 });
		expect(css).toMatchObject({ left: "0px", right: "0px", top: "auto", bottom: "0px", width: "auto" });
		expect(css.height).toBe("85dvh");
		expect(css.maxHeight).toBe("85dvh");
	});

	it("sizes the phone sheet inline, so no stylesheet rule can turn it back into full screen", () => {
		window.innerWidth = 390;
		window.innerHeight = 844;
		const host = document.createElement("div");
		placePanel(host, btn({ left: 300, right: 356, top: 700, bottom: 756 }));
		expect(host.style.height).toBe("85dvh");
		expect(host.style.top).toBe("auto");
	});

	it("is a full-height panel on the right on a phone held sideways, leaving Desk in view", () => {
		for (const [width, height] of [[844, 390], [667, 375], [932, 430]]) {
			const css = computePlacement({ btnRect: btn({ left: 760, right: 816, top: 300, bottom: 356 }), width, height });
			expect(css).toMatchObject({ left: "auto", right: "0px", top: "0px", bottom: "0px", width: "min(420px, 100%)" });
			expect(css.height).toBe("100dvh");
			expect(css.maxHeight).toBe("100dvh");
		}
	});

	it("sizes the landscape side panel inline, overriding the stylesheet's desktop height", () => {
		window.innerWidth = 844;
		window.innerHeight = 390;
		const host = document.createElement("div");
		placePanel(host, btn({ left: 760, right: 816, top: 300, bottom: 356 }));
		expect(host.style.height).toBe("100dvh");
		expect(host.style.top).toBe("0px");
		expect(host.style.left).toBe("auto");
	});

	it("keeps the tablet bottom sheet on a tablet held sideways", () => {
		const css = computePlacement({ btnRect: btn({ left: 20, right: 76, top: 10, bottom: 66 }), width: 1000, height: 700 });
		expect(css).toMatchObject({ left: "8px", right: "8px", bottom: "76px" });
	});

	it("becomes a bottom sheet under 1024px, whatever the saved launcher position", () => {
		const css = computePlacement({ btnRect: btn({ left: 20, right: 76, top: 10, bottom: 66 }), width: 800, height: 900 });
		expect(css).toMatchObject({ left: "8px", right: "8px", top: "auto", bottom: "76px", width: "auto" });
		expect(css.height).toBe("min(72dvh, calc(100svh - 92px))");
	});
});

afterEach(() => vi.restoreAllMocks());
