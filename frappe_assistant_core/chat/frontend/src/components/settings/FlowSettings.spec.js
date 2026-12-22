import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";

const getStatus = vi.fn();
const enable = vi.fn();
const stop = vi.fn();
const getDashboard = vi.fn();
const push = vi.fn();
const replace = vi.fn();
const setTrigger = vi.fn();
const listConnections = vi.fn();
const showError = vi.fn();
const showSuccess = vi.fn();

vi.mock("@/api/client", () => {
	const api = {
		flow: {
			getStatus: (...a) => getStatus(...a),
			enable: (...a) => enable(...a),
			stop: (...a) => stop(...a),
			setTrigger: (...a) => setTrigger(...a),
		},
		connections: { list: (...a) => listConnections(...a) },
		billing: { getDashboard: (...a) => getDashboard(...a) },
	};
	return { api, default: api };
});
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ showError, showSuccess }) }));
vi.mock("vue-router", () => ({ useRouter: () => ({ push, replace }) }));

import FlowSettings from "./FlowSettings.vue";
import { useUserStore } from "@/stores/userStore";
import { resetFlowStatus } from "@/composables/useFlowStatus";

const RouterLink = { props: ["to"], template: '<a :href="JSON.stringify(to)"><slot /></a>' };
const mountPage = async () => {
	const w = mount(FlowSettings, { global: { stubs: { RouterLink } } });
	await flushPromises();
	return w;
};

describe("FlowSettings", () => {
	beforeEach(() => {
		setActivePinia(createPinia());
		resetFlowStatus();
		// Production sets these once the access check answers for an admin.
		const store = useUserStore();
		store.registrationStatus = "ready";
		store.isAdmin = true;
		[getStatus, enable, stop, setTrigger, listConnections, getDashboard, push, replace, showError, showSuccess].forEach(
			(m) => m.mockReset()
		);
		getDashboard.mockResolvedValue({ usage: {} });
		listConnections.mockResolvedValue({ connections: [] });
	});

	it("sends a site without Flow away from the page", async () => {
		getStatus.mockResolvedValue({ flow: false });
		const w = await mountPage();
		expect(replace).toHaveBeenCalledWith({ name: "connections" });
		expect(w.find('[data-test="flow-enable"]').exists()).toBe(false);
	});

	it("points an unregistered site at registration, with no enable button", async () => {
		getStatus.mockResolvedValue({ flow: true, registered: false });
		useUserStore().registrationStatus = "not_registered";
		const w = await mountPage();
		expect(w.find('[data-test="flow-register"]').exists()).toBe(true);
		expect(w.find('[data-test="flow-enable"]').exists()).toBe(false);
		await w.get('[data-test="flow-register"]').trigger("click");
		expect(push).toHaveBeenCalledWith("/chat");
		expect(w.get('[data-test="flow-chip"]').text()).toBe("Not connected");
	});

	it("shows the two setup steps with step 1 done on a registered site", async () => {
		getStatus.mockResolvedValue({ flow: true, registered: true, using_fac_cloud: false, other_server: false });
		const w = await mountPage();
		expect(w.get('[data-test="flow-chip"]').text()).toBe("Ready");
		expect(w.findAll('[data-test="flow-steps"] > li')).toHaveLength(2);
		expect(w.get('[data-test="flow-step-connect"]').classes()).toContain("is-done");
		expect(w.get('[data-test="flow-step-enable"]').classes()).not.toContain("is-done");
		expect(w.find('[data-test="flow-register"]').exists()).toBe(false);
		expect(w.find('[data-test="flow-buy"]').exists()).toBe(false);
		expect(w.find('[data-test="flow-stop"]').exists()).toBe(false);
	});

	it("enables FAC Cloud once and then refetches the status", async () => {
		getStatus
			.mockResolvedValueOnce({ flow: true, registered: true, using_fac_cloud: false, other_server: false })
			.mockResolvedValueOnce({ flow: true, registered: true, using_fac_cloud: true, other_server: false });
		enable.mockResolvedValue({ chat_model: "auto", helper_model: "fast" });
		const w = await mountPage();
		await w.get('[data-test="flow-enable"]').trigger("click");
		await flushPromises();
		expect(enable).toHaveBeenCalledTimes(1);
		expect(getStatus).toHaveBeenCalledTimes(2);
		expect(w.find('[data-test="flow-enable"]').exists()).toBe(false);
		expect(w.find('[data-test="flow-buy"]').exists()).toBe(true);
	});

	it("keeps an automation that is still on within reach after FAC Cloud is stopped", async () => {
		// Production: the switch stays set on FAC Chat Settings when Flow stops using FAC Cloud.
		getStatus.mockResolvedValue({
			flow: true,
			registered: true,
			using_fac_cloud: false,
			other_server: false,
			automations: { flow_overdue_invoices: false, flow_stock_exceptions: true },
		});
		const w = await mountPage();
		expect(w.find('[data-test="flow-auto-flow_stock_exceptions"]').exists()).toBe(true);
	});

	it("warns when Flow uses another server and offers no button", async () => {
		getStatus.mockResolvedValue({ flow: true, registered: true, using_fac_cloud: false, other_server: true });
		const w = await mountPage();
		expect(w.find('[data-test="flow-other-server"]').exists()).toBe(true);
		expect(w.find('[data-test="flow-enable"]').exists()).toBe(false);
		expect(w.get('[data-test="flow-chip"]').text()).toBe("Uses another server");
	});

	describe("using FAC Cloud", () => {
		beforeEach(() => {
			getStatus.mockResolvedValue({
				flow: true,
				registered: true,
				using_fac_cloud: true,
				other_server: false,
				models: { chat: "Autopilot", helper: "Autopilot Lite" },
			});
			getDashboard.mockResolvedValue({
				usage: { flow: { connected: true, credits_used: 3200, since: "2026-12-01", paused: true } },
			});
		});

		it("shows Flow's usage, the paused notice and the site's plan credits", async () => {
			getDashboard.mockResolvedValue({
				usage: {
					flow: { connected: true, credits_used: 3200, paused: true },
					usage: { credit_quota: 5000, remaining: 1200, usage_percentage: 76, is_unlimited: false },
				},
				// The site's cached copy can lag FAC Cloud, so the page does not read it.
				subscription: { quota_total: -1, quota_used: 0, is_unlimited: true },
			});
			const w = await mountPage();
			expect(w.get('[data-test="flow-usage"]').text()).toContain("Flow used 3,200 credits this month");
			expect(w.find('[data-test="flow-paused"]').exists()).toBe(true);
			expect(w.get('[data-test="flow-plan-credits"]').text()).toBe("1,200 of 5,000 plan credits left for this site.");
			expect(w.get('[role="progressbar"]').attributes("aria-valuenow")).toBe("76");
			expect(w.get('[data-test="flow-note"]').text()).toBe("Everyone on this site uses the same credits.");
		});

		it("adds bought credits to a used-up plan, and does not warn while Flow still runs", async () => {
			getDashboard.mockResolvedValue({
				usage: {
					flow: { connected: true, credits_used: 40, paused: false },
					usage: { credit_quota: 5000, remaining: 0, usage_percentage: 120, is_unlimited: false },
					credit_balance: 750,
				},
			});
			const w = await mountPage();
			expect(w.get('[data-test="flow-plan-credits"]').text()).toBe("0 of 5,000 plan credits left for this site.");
			expect(w.get('[data-test="flow-bought-credits"]').text()).toBe("Plus 750 bought credits.");
			expect(w.get('[role="progressbar"] span').classes()).not.toContain("is-paused");
		});

		it("says it is paused, and names the models Flow now uses", async () => {
			const w = await mountPage();
			expect(w.get('[data-test="flow-chip"]').text()).toBe("Paused: out of credits");
			expect(w.get('[data-test="flow-models"]').text()).toContain("Autopilot Lite");
			expect(w.find('[data-test="flow-steps"]').exists()).toBe(false);
		});

		it("names the apps the admin connected, the ones that work", async () => {
			listConnections.mockResolvedValue({
				connections: [
					{ server_name: "GitHub", enabled: 1, status: "Active" },
					{ server_name: "Gmail", enabled: 0, status: "Active" },
				],
			});
			const w = await mountPage();
			expect(w.get('[data-test="flow-apps"]').text()).toBe("GitHub");
			expect(w.text()).toContain("Each person uses their own, and needs a FAC Chat seat.");
		});

		it("switches an automation, then shows what the site says", async () => {
			const automations = { flow_overdue_invoices: false, flow_stock_exceptions: false };
			const on = { flow: true, registered: true, using_fac_cloud: true, other_server: false };
			getStatus
				.mockResolvedValueOnce({ ...on, automations })
				.mockResolvedValueOnce({ ...on, automations: { ...automations, flow_stock_exceptions: true } });
			setTrigger.mockResolvedValue({});
			const w = await mountPage();
			const toggle = () => w.get('[data-test="flow-auto-flow_stock_exceptions"] [role="switch"]');
			await toggle().trigger("click");
			await flushPromises();
			expect(setTrigger).toHaveBeenCalledWith("flow_stock_exceptions", true);
			expect(toggle().attributes("aria-checked")).toBe("true");
		});

		it("offers no automations on a site without ERPNext", async () => {
			const w = await mountPage();
			expect(w.find('[data-test="flow-auto-flow_stock_exceptions"]').exists()).toBe(false);
		});

		it("warns before a stop that would leave Flow without a model", async () => {
			const w = await mountPage();
			await w.get('[data-test="flow-stop"]').trigger("click");
			expect(w.get('[data-test="flow-stop-prompt"]').text()).toContain("Flow has no other model");
			expect(w.get('[data-test="flow-stop-confirm"]').text()).toBe("Stop anyway");
		});

		it("says On while there are credits", async () => {
			getDashboard.mockResolvedValue({ usage: { flow: { connected: true, credits_used: 10, paused: false } } });
			const w = await mountPage();
			expect(w.get('[data-test="flow-chip"]').text()).toBe("On");
			expect(w.find('[data-test="flow-paused"]').exists()).toBe(false);
		});

		it("sends Buy credits to Billing instead of building a checkout", async () => {
			const w = await mountPage();
			await w.get('[data-test="flow-buy"]').trigger("click");
			expect(push).toHaveBeenCalledWith({ name: "settings-billing" });
		});

		it("asks before stopping, and stops only on confirm", async () => {
			stop.mockResolvedValue({ assistant_model: null });
			const w = await mountPage();
			await w.get('[data-test="flow-stop"]').trigger("click");
			expect(stop).not.toHaveBeenCalled();
			await w.get('[data-test="flow-stop-cancel"]').trigger("click");
			expect(w.find('[data-test="flow-stop-prompt"]').exists()).toBe(false);
			await w.get('[data-test="flow-stop"]').trigger("click");
			await w.get('[data-test="flow-stop-confirm"]').trigger("click");
			await flushPromises();
			expect(stop).toHaveBeenCalledTimes(1);
			expect(getStatus).toHaveBeenCalledTimes(2);
		});
	});
});
