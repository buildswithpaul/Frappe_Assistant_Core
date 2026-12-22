import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";

const getStatus = vi.fn();
const getDashboard = vi.fn();

vi.mock("@/api/client", () => {
	const api = {
		flow: { getStatus: (...a) => getStatus(...a) },
		billing: { getDashboard: (...a) => getDashboard(...a) },
	};
	return { api, default: api };
});

import FlowConnectionRow from "./FlowConnectionRow.vue";
import { useUserStore } from "@/stores/userStore";
import { resetFlowStatus } from "@/composables/useFlowStatus";

const RouterLink = { props: ["to"], template: '<a :href="JSON.stringify(to)"><slot /></a>' };
const mountRow = async () => {
	const w = mount(FlowConnectionRow, { global: { stubs: { RouterLink } } });
	await flushPromises();
	return w;
};

describe("FlowConnectionRow", () => {
	beforeEach(() => {
		setActivePinia(createPinia());
		resetFlowStatus();
		[getStatus, getDashboard].forEach((m) => m.mockReset());
		getDashboard.mockResolvedValue({ usage: {} });
		// Production sets these once the access check answers for an admin.
		const store = useUserStore();
		store.registrationStatus = "ready";
		store.isAdmin = true;
	});

	it("shows Flow with its chip to an admin on a site where Flow is installed, linking to setup", async () => {
		getStatus.mockResolvedValue({ flow: true, registered: true, using_fac_cloud: false, other_server: false });
		const w = await mountRow();
		expect(w.get('[data-test="flow-row"]').attributes("href")).toContain("connections-flow");
		expect(w.get('[data-test="flow-row-chip"]').text()).toBe("Ready");
	});

	it("names the paused state when Flow is out of credits", async () => {
		getStatus.mockResolvedValue({ flow: true, registered: true, using_fac_cloud: true });
		getDashboard.mockResolvedValue({ usage: { flow: { connected: true, paused: true } } });
		const w = await mountRow();
		expect(w.get('[data-test="flow-row-chip"]').text()).toBe("Paused: out of credits");
	});

	it("says what Flow used this month once it runs on FAC Cloud", async () => {
		getStatus.mockResolvedValue({ flow: true, registered: true, using_fac_cloud: true });
		getDashboard.mockResolvedValue({ usage: { flow: { connected: true, credits_used: 412.5 } } });
		const w = await mountRow();
		expect(w.get('[data-test="flow-row-meta"]').text()).toBe("412.5 credits used this month");
	});

	it("is absent on a site without Flow", async () => {
		getStatus.mockResolvedValue({ flow: false });
		const w = await mountRow();
		expect(w.find('[data-test="flow-row"]').exists()).toBe(false);
	});

	it("is absent for a non-admin, who never asks the admin-only endpoint", async () => {
		useUserStore().isAdmin = false;
		getStatus.mockResolvedValue({ flow: true, registered: true });
		const w = await mountRow();
		expect(getStatus).not.toHaveBeenCalled();
		expect(w.find('[data-test="flow-row"]').exists()).toBe(false);
	});
});
