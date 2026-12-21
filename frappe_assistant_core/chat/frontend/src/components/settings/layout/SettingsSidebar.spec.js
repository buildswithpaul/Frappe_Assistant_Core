import { beforeEach, describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";

const getStatus = vi.fn();
vi.mock("@/api/client", () => ({
	api: { flow: { getStatus: (...a) => getStatus(...a) } },
	default: { flow: { getStatus: (...a) => getStatus(...a) } },
}));
vi.mock("vue-router", () => ({ useRouter: () => ({ push: vi.fn(), back: vi.fn() }) }));

import SettingsSidebar from "./SettingsSidebar.vue";
import { useUserStore } from "@/stores/userStore";
import { resetFlowStatus } from "@/composables/useFlowStatus";

describe("SettingsSidebar", () => {
	beforeEach(() => {
		setActivePinia(createPinia());
		resetFlowStatus();
		getStatus.mockReset().mockResolvedValue({ flow: true });
		// Production sets these once the access check answers for an admin.
		const store = useUserStore();
		store.isAdmin = true;
		store.billingEnabled = true;
	});

	it("has no Flow entry, even for an admin on a site with Flow; it lives in Connections", () => {
		const w = mount(SettingsSidebar, { global: { stubs: { RouterLink: { template: "<a><slot /></a>" } } } });
		expect(w.text()).toContain("Billing");
		expect(w.text()).not.toContain("Flow");
		expect(getStatus).not.toHaveBeenCalled();
	});
});
