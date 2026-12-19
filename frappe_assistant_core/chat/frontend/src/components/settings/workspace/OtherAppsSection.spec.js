import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";

const list = vi.fn();
const setEnabled = vi.fn();
const showError = vi.fn();
const showSuccess = vi.fn();

vi.mock("@/api/client", () => {
	const api = { embedApps: { list: (...a) => list(...a), setEnabled: (...a) => setEnabled(...a) } };
	return { api, default: api };
});
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ showError, showSuccess }) }));

import OtherAppsSection from "./OtherAppsSection.vue";

const HELPDESK = { app: "helpdesk", title: "Helpdesk", route: "/helpdesk", enabled: false };
const CRM = { app: "crm", title: "CRM", route: "/crm", enabled: true };

const mountSection = async () => {
	const w = mount(OtherAppsSection);
	await flushPromises();
	return w;
};

const switchOf = (w, app) => w.get(`[data-test="other-app-${app}"] [data-test="other-app-switch"]`);

describe("OtherAppsSection", () => {
	beforeEach(() => {
		[list, setEnabled, showError, showSuccess].forEach((m) => m.mockReset());
	});

	it("lists each app with its route and whether it shows the widget", async () => {
		list.mockResolvedValue([{ ...HELPDESK }, { ...CRM }]);
		const w = await mountSection();
		expect(w.get('[data-test="other-app-helpdesk"]').text()).toContain("/helpdesk");
		expect(switchOf(w, "helpdesk").attributes("aria-checked")).toBe("false");
		expect(switchOf(w, "crm").attributes("aria-checked")).toBe("true");
	});

	it("saves a switch as it is flipped", async () => {
		list.mockResolvedValue([{ ...HELPDESK }]);
		setEnabled.mockResolvedValue({ app_name: "helpdesk", enabled: true });
		const w = await mountSection();
		await switchOf(w, "helpdesk").trigger("click");
		await flushPromises();
		expect(setEnabled).toHaveBeenCalledWith("helpdesk", true);
		expect(switchOf(w, "helpdesk").attributes("aria-checked")).toBe("true");
		expect(showSuccess).toHaveBeenCalled();
	});

	it("leaves the switch where the server has it when saving fails", async () => {
		list.mockResolvedValue([{ ...HELPDESK }]);
		setEnabled.mockRejectedValue(new Error("Not allowed"));
		const w = await mountSection();
		await switchOf(w, "helpdesk").trigger("click");
		await flushPromises();
		expect(showError).toHaveBeenCalledWith("Not allowed");
		expect(switchOf(w, "helpdesk").attributes("aria-checked")).toBe("false");
	});

	it("says so when no such app is installed", async () => {
		list.mockResolvedValue([]);
		const w = await mountSection();
		expect(w.find('[data-test="other-apps-empty"]').exists()).toBe(true);
	});

	it("offers a retry when the apps cannot be loaded", async () => {
		list.mockRejectedValueOnce(new Error("down")).mockResolvedValueOnce([{ ...CRM }]);
		const w = await mountSection();
		await w.get('[data-test="other-apps-retry"]').trigger("click");
		await flushPromises();
		expect(w.find('[data-test="other-app-crm"]').exists()).toBe(true);
	});
});
