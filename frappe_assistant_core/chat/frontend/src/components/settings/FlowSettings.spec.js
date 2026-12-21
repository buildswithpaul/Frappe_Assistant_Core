import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";

const getStatus = vi.fn();
const enable = vi.fn();
const stop = vi.fn();
const getDashboard = vi.fn();
const push = vi.fn();
const replace = vi.fn();
const showError = vi.fn();
const showSuccess = vi.fn();

vi.mock("@/api/client", () => {
	const api = {
		flow: {
			getStatus: (...a) => getStatus(...a),
			enable: (...a) => enable(...a),
			stop: (...a) => stop(...a),
		},
		billing: { getDashboard: (...a) => getDashboard(...a) },
	};
	return { api, default: api };
});
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ showError, showSuccess }) }));
vi.mock("vue-router", () => ({ useRouter: () => ({ push, replace }) }));

import FlowSettings from "./FlowSettings.vue";
import { useUserStore } from "@/stores/userStore";
import { resetFlowStatus } from "@/composables/useFlowStatus";

const mountPage = async () => {
	const w = mount(FlowSettings);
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
		[getStatus, enable, stop, getDashboard, push, replace, showError, showSuccess].forEach((m) => m.mockReset());
		getDashboard.mockResolvedValue({ usage: {} });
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

	it("shows the three steps with step 1 done on a registered site", async () => {
		getStatus.mockResolvedValue({ flow: true, registered: true, using_fac_cloud: false, other_server: false });
		const w = await mountPage();
		expect(w.get('[data-test="flow-chip"]').text()).toBe("Ready");
		expect(w.findAll('[data-test="flow-steps"] > li')).toHaveLength(3);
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

		it("shows usage, the paused notice and the shared-credits note", async () => {
			const w = await mountPage();
			expect(w.get('[data-test="flow-usage"]').text()).toContain("Flow used 3,200 credits this month");
			expect(w.find('[data-test="flow-paused"]').exists()).toBe(true);
			expect(w.text()).toContain(
				"Everyone on this site uses the same credits. Connected apps in Flow need a FAC Chat seat."
			);
		});

		it("says it is paused, and names the models Flow now uses", async () => {
			const w = await mountPage();
			expect(w.get('[data-test="flow-chip"]').text()).toBe("Paused: out of credits");
			expect(w.get('[data-test="flow-models"]').text()).toBe(
				"Flow's Assistant chats on Autopilot, and quick tasks use Autopilot Lite."
			);
			expect(w.get('[data-test="flow-step-done"]').classes()).toContain("is-done");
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
